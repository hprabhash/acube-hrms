# Backup and point-in-time restore runbook

Owner decision D-34 (NFR-005), 2026-12-20, sets these targets:
- 99.5% monthly availability in the first year.
- A daily full backup plus continuous WAL archiving, encrypted, in a separate location.
- **RPO ≤ 15 minutes, RTO ≤ 4 hours.**
- A restore drill every quarter, with the results recorded below.

The scripts live in `ops/backup/`. Running them on real hosting depends on D-35: hosting is prepared only, with no deployment until the owner authorizes it.

## The kit

| Script | What it does |
|---|---|
| `base-backup.sh --dest DIR --key KEY [--retain-days 35] -- <pg_basebackup connection flags>` | Takes the daily full backup: `pg_basebackup` (tar, gzip, with its WAL, SHA-256 manifest), verifies it with `pg_verifybackup` and encrypts each file. It writes `MANIFEST.sha256` of the encrypted files and removes backups past the retention, never the newest. |
| `wal-archive.sh ARCHIVE KEY %p %f` | The `archive_command`. It encrypts each WAL segment into the archive with its checksum. A retry of an identical segment succeeds; a different segment under an archived name is refused. |
| `wal-restore.sh ARCHIVE KEY %f %p` | The `restore_command`. It checks the checksum and decrypts. |
| `restore-pitr.sh --backup DIR --wal ARCHIVE --key KEY --data NEW_DIR [--target-time TS] [--port P]` | Restores into a **new, empty** folder only: it checks the manifest before decrypting, unpacks, writes the recovery settings, starts the server and waits for promotion at the target. |
| `drill.sh [WORK_DIR]` | The drill. It runs a throwaway cluster through backup, writes, a point-in-time restore and the refusal checks, and touches no other cluster. |

**Encryption.** The scripts use AES-256-CBC with PBKDF2 (200,000 iterations), keyed from a key file of at least 32 bytes that only the backup user can read. Keep the key in the secrets manager, and keep a sealed offline copy with the owner: **a backup without its key cannot be restored.** On AWS, the backup bucket adds SSE-KMS, versioning and object lock, in another region or account (D-35).

## PostgreSQL settings (production)

```
wal_level = replica
archive_mode = on
archive_timeout = 300          # a segment is archived at least every 5 minutes: RPO ≤ 15 min with margin
archive_command = '/opt/acube/ops/backup/wal-archive.sh /backups/wal /etc/acube/backup.key %p %f'
```

**The backup role.** Create it with `CREATE ROLE acube_backup LOGIN REPLICATION`, and allow it in `pg_hba.conf` from the backup host only.

**Schedules.**
- `base-backup.sh` runs daily at 01:30 IST, outside business hours.
- Alerts:
  - `pg_stat_archiver.failed_count` rises, or `last_archived_time` is older than 10 minutes.
  - The daily backup is missing or exits non-zero.
- WAL older than the oldest kept base backup can be deleted. Use `pg_archivecleanup` against the `.enc` names, with the oldest backup's starting segment from its `backup_label`.

## Restoring

1. **Decide the target time** from the incident timeline, in IST with its offset (for example `2026-12-20 10:15:00+05:30`). Choose the moment just before the damage.
2. **Stop writes.** Put up the maintenance page, the designed 503, and stop the API and workers.
3. **Restore to a new folder or host:**
   ```
   restore-pitr.sh --backup /backups/base/<newest before the target> --wal /backups/wal \
     --key /etc/acube/backup.key --data /restore/pgdata --target-time '<target>' --port 5440
   ```
4. **Check** on port 5440:
   - the row counts of the payroll, leave and attendance tables;
   - the newest `audit_events` row is before the target;
   - `SELECT pg_is_in_recovery()` is `f`.
5. **Switch over.** Point the API at the restored server, or move its data folder into place. Run `goose status` to confirm the schema version, then start the API and workers and take down the maintenance page.
6. **Record it:** the times, who did it, the target and the result, in an incident note and in the table below.

**Never restore over the live data folder.** The script refuses a folder that isn't empty.

## Drill record

| Date | Where | Backup | Restore to target | Checks | Result |
|---|---|---|---|---|---|
| 2026-12-20 | Local (Windows 11, PostgreSQL 19, throwaway cluster) | 3 s | 44 s, including WAL replay | 12 of 12 (see below) | **Passed** |

The checks in the 2026-12-20 drill (`ops/backup/drill.sh`) were:
- **The backup.**
  - The manifest lists the base, its WAL and `backup_manifest`, all encrypted.
  - The WAL after the target reached the archive, and the archive holds no plain WAL.
- **The refusals.**
  - A wrong key is refused.
  - A tampered backup is refused before decrypting.
  - A non-empty data folder is refused.
  - A different WAL segment under an archived name is refused.
- **The restore.**
  - The server left recovery.
  - The 100 rows from before the backup came back.
  - The 50 rows written after the backup but before the target came back (replayed from the WAL archive).
  - The 25 rows after the target are absent.
  - The restored server takes writes.

**Next drill:** by 2026-03-31, the first on the real hosting once D-35 is authorized, with a production-sized copy to measure the RTO.
