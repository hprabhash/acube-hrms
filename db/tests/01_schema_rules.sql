-- Schema-wide rules from Prompt 04 and ADR-008, checked against the catalog so
-- that every future table is covered automatically.

-- Every table that has tenant_id has row-level security enabled and at least one policy.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE c.relkind = 'r'
      AND (NOT c.relrowsecurity OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))),
  NULL::text,
  'tables with tenant_id but without row-level security or a policy');

-- Every tenant table with an id column has a unique key on (tenant_id, id),
-- so other tenant tables can reference it with a composite foreign key.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind = 'r'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'id')
      AND NOT EXISTS (
        SELECT 1 FROM pg_index i
         WHERE i.indrelid = c.oid AND i.indisunique AND i.indnatts = 2
           AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
                  FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum = ANY (i.indkey))
               = ARRAY['id', 'tenant_id'])),
  NULL::text,
  'tenant tables without a unique (tenant_id, id) key');

-- A foreign key from a tenant table to another tenant table must include tenant_id.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(con.conname, ', ' ORDER BY con.conname)
     FROM pg_constraint con
     JOIN pg_class src ON src.oid = con.conrelid
     JOIN pg_class dst ON dst.oid = con.confrelid
     JOIN pg_namespace n ON n.oid = src.relnamespace AND n.nspname = 'public'
    WHERE con.contype = 'f'
      AND dst.relname <> 'tenants'
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = src.oid AND a.attname = 'tenant_id')
      AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = dst.oid AND a.attname = 'tenant_id')
      AND NOT ((SELECT attnum FROM pg_attribute WHERE attrelid = src.oid AND attname = 'tenant_id') = ANY (con.conkey))),
  NULL::text,
  'cross-table foreign keys that do not include tenant_id');

-- No floating-point or money columns anywhere.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(table_name || '.' || column_name, ', ')
     FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type IN ('real', 'double precision', 'money')),
  NULL::text,
  'floating-point or money columns');

-- Instants are timestamptz; business dates are date.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(table_name || '.' || column_name, ', ')
     FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name <> 'goose_db_version'
      AND ((column_name LIKE '%\_at' AND data_type <> 'timestamp with time zone')
        OR (column_name LIKE '%\_until' AND data_type <> 'timestamp with time zone')
        OR (column_name LIKE '%\_date' AND data_type <> 'date')
        OR data_type = 'timestamp without time zone')),
  NULL::text,
  'columns breaking the instant and date naming rules');

-- Security-definer functions pin their search_path.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(p.proname, ', ')
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'app'
    WHERE p.prosecdef AND NOT EXISTS (
      SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) cfg WHERE cfg LIKE 'search_path=%')),
  NULL::text,
  'security-definer functions without a fixed search_path');

-- The application role has no access to platform tables and cannot change audit records.
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'platform_users', 'SELECT'), 'acube_app can read platform_users');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'platform_sessions', 'SELECT'), 'acube_app can read platform_sessions');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'platform_audit_events', 'SELECT'), 'acube_app can read platform_audit_events');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'audit_events', 'UPDATE'), 'acube_app can update audit_events');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'audit_events', 'DELETE'), 'acube_app can delete audit_events');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'goose_db_version', 'INSERT'), 'acube_app can write migration history');
SELECT pg_temp.assert_true(NOT has_table_privilege('acube_app', 'tenants', 'INSERT'), 'acube_app can create tenants');

-- The four roles never bypass row-level security and are not superusers.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(rolname, ', ' ORDER BY rolname) FROM pg_roles
    WHERE rolname IN ('acube_owner', 'acube_app', 'acube_platform', 'acube_auth') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)),
  NULL::text,
  'application roles with SUPERUSER, BYPASSRLS, CREATEROLE or CREATEDB');
SELECT pg_temp.assert_eq(
  (SELECT count(*) FROM pg_roles WHERE rolname IN ('acube_owner', 'acube_app', 'acube_platform', 'acube_auth')), 4::bigint,
  'application roles present');

-- The four roles are members of no other role, so none can SET ROLE into the
-- owner (which bypasses row-level security as table owner) or anything else.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(r.rolname || ' in ' || g.rolname, ', ' ORDER BY r.rolname)
     FROM pg_auth_members m
     JOIN pg_roles r ON r.oid = m.member
     JOIN pg_roles g ON g.oid = m.roleid
    WHERE r.rolname IN ('acube_owner', 'acube_app', 'acube_platform', 'acube_auth')),
  NULL::text,
  'application roles that are members of another role');

-- The platform role never deletes: tenants are suspended, not deleted (PLAT-002),
-- and platform work on tenant data is create, read and update only.
SELECT pg_temp.assert_eq(
  (SELECT string_agg(c.relname, ', ' ORDER BY c.relname)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind = 'r' AND (has_table_privilege('acube_platform', c.oid, 'DELETE') OR has_table_privilege('acube_platform', c.oid, 'TRUNCATE'))),
  NULL::text,
  'tables the platform role can delete from');
