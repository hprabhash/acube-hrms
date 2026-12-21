# AWS deployment runbook (prepared, not run)

- **Decision:** D-35 (owner, 2026-12-20): AWS Mumbai (`ap-south-1`), with RDS PostgreSQL, S3, SES, a managed container service and ClamAV.
- **Status:** prepared only. **Nothing has been created, bought or deployed.**
  - Every step below that touches AWS needs the owner's separate, explicit go-ahead, an AWS account and an approved budget.
  - The Terraform (`infra/aws`) and the images (`ops/docker`) have not been validated or built on this machine. Docker was not running and no Terraform CLI is installed, and installing either needs the owner's approval. See "Checks still to run" below.

## What it builds

| Part | Service | Notes |
| ---- | ------- | ----- |
| Network | VPC across 2 zones | Public subnets hold only the load balancer and NAT. The containers and the database run in private subnets. Rejected traffic goes to flow logs. |
| Entry | Application Load Balancer and WAF | TLS 1.3/1.2 only, HTTP redirected to HTTPS, the AWS common rule set. The load balancer reaches only the web app. |
| Web | ECS Fargate (`web`) | Next.js standalone. The browser calls `/api/v1` on the web origin, and the web proxies it to the API (ADR-007). |
| API | ECS Fargate (`api`) | Reached only from the web app, at `api.<name>.internal:8080`. |
| Worker | ECS Fargate (`worker`) | The same image, run as `api worker`. River jobs, the mailer, purges and reminders. |
| Virus scan | ECS Fargate (`clamav`) | clamd on 3310, reachable from the API and the worker only. |
| Database | RDS PostgreSQL | Multi-AZ in production, encrypted with the project key, private. Automated backups with point-in-time recovery, 14 days. |
| Files | S3 | Private, KMS-encrypted, versioned, TLS only. Old versions expire after 30 days, so an erasure completes. |
| Email | SES | DKIM, a configuration set that requires TLS and suppresses bounces and complaints. Sending goes through the SMTP interface. |
| Secrets | Secrets Manager | One empty secret per secret setting. The operator sets the values, so they never enter Terraform state. |
| Keys | KMS | One customer-managed key with rotation. |
| Monitoring | CloudWatch and SNS | Container logs kept 90 days. Alarms on database CPU and storage, web 5xx responses and unhealthy targets. |

## Steps (each needs the owner's go-ahead)

1. **Account.**
   - An AWS account owned by the company, with MFA on the root user and no root access keys.
   - A named IAM Identity Center user for the operator.
   - A budget alarm at the approved monthly figure.
2. **Terraform state.** Create an S3 bucket (versioned, encrypted, private) and a lock, then write `backend.hcl` (not committed) with the bucket, `key = "acube/<environment>.tfstate"`, `region = "ap-south-1"`, `encrypt = true` and `use_lockfile = true`.
3. **Certificate.** Request an ACM certificate for the web app's domain in `ap-south-1` and validate it in DNS.
4. **Check PostgreSQL.**
   - Run `aws rds describe-db-engine-versions --engine postgres --region ap-south-1`.
   - If 19 is offered, set `postgres_engine_version = "19"`.
   - Otherwise stay on 18, and first run the full database and Go suites against a local PostgreSQL 18 (D-35).
5. **Apply.**
   - `terraform init -backend-config=backend.hcl`
   - `terraform plan -var-file=staging.tfvars`. Review the plan with the owner.
   - `terraform apply`.
   - Staging comes first; production only after staging is approved.
6. **Email.**
   - Publish the three DKIM CNAMEs from the `ses_dkim_tokens` output, plus SPF (`v=spf1 include:amazonses.com -all` on the MAIL FROM domain) and DMARC (`_dmarc` TXT, starting at `p=none` with a reporting address, then `quarantine`).
   - Request SES production access (new accounts start in the sandbox).
   - Create SES SMTP credentials for the `…-ses-smtp` user.
7. **Secrets.** Set every secret under `<name>/` (`aws secretsmanager put-secret-value`):
   - The database URLs, one per runtime role, with `sslmode=verify-full` and the RDS CA bundle.
   - The keys: generate each 32-byte hex key fresh (`openssl rand -hex 32`); never reuse local or staging keys.
   - The mailer's OpenPGP private key, ASCII-armoured and unprotected: the API refuses a passphrase-protected key; the secret store is what protects it.
   - The SES SMTP username and password.
   - The Google client secret.
8. **Database roles and migrations.**
   - Connect once as the RDS master user (its secret is in the `database_master_secret` output) from a short-lived task or bastion inside the VPC.
   - Run `CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE SCHEMA IF NOT EXISTS ext; CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA ext;`.
   - Run `db/bootstrap/roles.sql`, then give each role its own password, matching its secret.
   - Grant `acube_owner` `CREATE` on the database.
   - Run the `migrate` task (`goose up` as `acube_owner`) before each deploy. Migrations are expand-and-contract (ADR-005), and a down migration refuses to run outside a local test database.
9. **Images.**
   - CI builds `api`, `web`, `migrate` and `clamav` once per commit for ARM64 (ClamAV for x86_64), tags them with the commit, scans them and pushes them to ECR.
   - Pin every base image to its digest first.
   - Set `image_tag` and apply.
10. **First company.**
    - Create the platform operator, then the first company and its admin, through the platform console (D-07 (4)).
    - Turn on the company's email sending once SES is out of the sandbox.
11. **Backups.**
    - RDS keeps point-in-time recovery for 14 days.
    - Rehearse a restore to a new instance before go-live, and record the time against NFR-005 (RTO 4 hours).
    - The local drill is `ops/backup/drill.sh` (Z-54).

## Rollback

Redeploy the previous image tag. The database stays on the new schema, which the previous version supports (expand and contract). A failed deployment rolls back by itself (ECS deployment circuit breaker).

## Checks still to run (need approval or access)

- `terraform fmt -check`, `terraform validate` and a policy scan (for example `checkov` or `tflint`) on `infra/aws`. This needs the Terraform CLI.
- `docker build` of the four images, and a vulnerability scan of each. This needs Docker running.
- The password-hashing benchmark on the API task size (KL-45): `go test -run - -bench . -benchtime 20x ./internal/identity/password` from `apps/api`, built for the task, for example as a one-off task in staging. The target is about 100 ms for one verification; it measured 75 ms on the development laptop.
- The S3 and ClamAV adapters and `ACUBE_MAILER_PRIVATE_KEY` are built and tested locally against a fake S3 (it checks the request signatures) and a fake clamd (Z-55b). Their first run against the real bucket and the ClamAV task is part of the staging deployment.

## Cost estimate

See [AWS_COST_ESTIMATE.md](AWS_COST_ESTIMATE.md).
