-- Migration 00106 (D-36b, owner 2026-12-20; AUTH-002, AUTH-003): Google sign-in only for the
-- company's own email domains. The list is lower-case host names, at most 20, never gmail.com or
-- googlemail.com; empty, Google is unavailable. A sign-in, a link and an invitation acceptance
-- each need the email's domain on the list and Google's hosted-domain claim to name it. An
-- identity linked earlier outside the list no longer signs in. Red first: before 00106 the list
-- and the checks do not exist. Synthetic data only.
\i db/tests/_assertions.sql

\set A '''00000000-0000-7000-8000-00000000000a'''
\set B '''00000000-0000-7000-8000-00000000000b'''
\set a1 '''00000000-0000-7000-8000-0000000000a1'''
\set k1 '''00000000-0000-7000-8000-000000012801'''
\set k2 '''00000000-0000-7000-8000-000000012802'''
\set ISS '''https://accounts.google.com'''

-- k1 is active in Tenant A with a Google identity linked before the list existed, from a
-- consumer account; k2 is active with a Workspace identity at the company's domain.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  (:k1, :A, 'kiran@tenant-a.example', 'Kiran K', 'active'),
  (:k2, :A, 'kala@tenant-a.example', 'Kala K', 'active');
INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES
  (:A, :k1, :ISS, 'google-subject-k1', 'kiran.personal@gmail.com'),
  (:A, :k2, :ISS, 'google-subject-k2', 'kala@tenant-a.example');

-- 1. The list: empty by default, validated.
SELECT pg_temp.assert_eq((SELECT string_agg(cardinality(google_sign_in_domains)::text, ',' ORDER BY tenant_id) FROM organization_settings), '0,0',
  'no company lists a domain by default');
SELECT pg_temp.assert_fails($$UPDATE organization_settings SET google_sign_in_domains = '{gmail.com}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'gmail.com cannot be listed');
SELECT pg_temp.assert_fails($$UPDATE organization_settings SET google_sign_in_domains = '{googlemail.com}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'googlemail.com cannot be listed');
SELECT pg_temp.assert_fails($$UPDATE organization_settings SET google_sign_in_domains = '{Tenant-A.example}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'upper case is refused (the API lowers it first)');
SELECT pg_temp.assert_fails($$UPDATE organization_settings SET google_sign_in_domains = '{localhost}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'a name without a dot is refused');
SELECT pg_temp.assert_fails($$UPDATE organization_settings SET google_sign_in_domains = '{a.example,a.example}' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  '23514', 'a repeat is refused');
SELECT pg_temp.assert_fails(format($$UPDATE organization_settings SET google_sign_in_domains = %L WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'$$,
  (SELECT array_agg('d' || g || '.example') FROM generate_series(1, 21) g)), '23514', 'more than 20 are refused');

-- 2. With no domain listed, nobody signs in with Google.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-a.example', 'tenant-a.example')), 0::bigint,
  'an empty list: Google is unavailable');
RESET ROLE;

UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = :A;

-- 3. Sign-in: the email's domain and the hosted domain (the Workspace organization) are both listed.
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT user_id::text FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-a.example', 'tenant-a.example')), :k2,
  'a Workspace account at the listed domain signs in');
SELECT pg_temp.assert_eq((SELECT user_id::text FROM app.find_google_account(:ISS, 'google-subject-k2', 'Kala@Tenant-A.example', 'TENANT-A.example')), :k2,
  'case does not matter');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-a.example', NULL)), 0::bigint,
  'no hosted-domain claim (not a Workspace account): refused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-a.example', 'other.example')), 0::bigint,
  'a Workspace organization whose domain is not listed: refused');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@labs.tenant-a.example', 'tenant-a.example')), 0::bigint,
  'an email at a domain that is not listed: refused, even inside the listed organization');
RESET ROLE;
-- A Workspace organization's secondary domain: Google's hd names the primary domain, so an email at
-- the secondary one carries the primary as hd. Both listed: allowed.
UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example,labs.tenant-a.example}' WHERE tenant_id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT user_id::text FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@labs.tenant-a.example', 'tenant-a.example')), :k2,
  'an email at a listed secondary domain of a listed organization signs in');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@labs.tenant-a.example', 'other.example')), 0::bigint,
  'a listed email domain under an organization that is not listed: refused');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k1', 'kiran.personal@gmail.com', NULL)), 0::bigint,
  'an earlier consumer link signs in no more');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-b.example', 'tenant-b.example')), 0::bigint,
  'another company''s domain does not open this company');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = :A;
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.find_google_account(:ISS, 'google-subject-k2', 'kala@tenant-a.example', 'tenant-a.example')), 0::bigint,
  'the switch off still hides Google');
RESET ROLE;
UPDATE organization_settings SET google_sign_in_allowed = true WHERE tenant_id = :A;

-- 4. Invitations offer Google only for a listed domain.
INSERT INTO users (id, tenant_id, email, display_name, status) VALUES
  ('00000000-0000-7000-8000-000000012803', :A, 'ira@tenant-a.example', 'Ira I', 'invited'),
  ('00000000-0000-7000-8000-000000012804', :A, 'ishaan@elsewhere.example', 'Ishaan I', 'invited');
INSERT INTO invitations (tenant_id, user_id, token_hash, invited_by_user_id, expires_at) VALUES
  (:A, '00000000-0000-7000-8000-000000012803', app.token_hash(repeat('a3', 32)), :a1, now() + interval '2 days'),
  (:A, '00000000-0000-7000-8000-000000012804', app.token_hash(repeat('a4', 32)), :a1, now() + interval '2 days');
SET ROLE acube_auth;
SELECT pg_temp.assert_eq((SELECT array_to_string(sign_in_methods, ',') FROM app.auth_inspect_invitation(repeat('a3', 32))), 'password,google',
  'Google is offered at a listed domain');
SELECT pg_temp.assert_eq((SELECT array_to_string(sign_in_methods, ',') FROM app.auth_inspect_invitation(repeat('a4', 32))), 'password',
  'and not at another domain');
SELECT pg_temp.assert_eq((SELECT count(*) FROM app.auth_invitation_google_context(repeat('a4', 32))), 0::bigint, 'no Google acceptance context there');
SELECT pg_temp.assert_eq(app.auth_accept_invitation_google(repeat('a3', 32), :ISS, 'google-subject-ira', 'ira@tenant-a.example', NULL,
  pg_temp.asrt('00000000-0000-7000-8000-000000012803', 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-ira')), NULL, NULL), NULL::text,
  'an acceptance without the hosted-domain claim is refused');
SELECT pg_temp.assert_true(app.auth_accept_invitation_google(repeat('a3', 32), :ISS, 'google-subject-ira', 'ira@tenant-a.example', 'tenant-a.example',
  pg_temp.asrt('00000000-0000-7000-8000-000000012803', 'google', '-', 'link_google', pg_temp.gctx(:ISS, 'google-subject-ira')), NULL, NULL) ~ '^[0-9a-f]{64}$',
  'with it, the invitation is accepted');
RESET ROLE;

-- 5. Who may call what.
SELECT pg_temp.assert_eq((SELECT count(*) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_worker', 'acube_platform']) r
  WHERE has_function_privilege(r, 'app.google_domain_ok(uuid, text, text)', 'EXECUTE')
     OR has_function_privilege(r, 'app.google_email_listed(uuid, text)', 'EXECUTE')), 0::bigint, 'the domain checks are internal');
SELECT pg_temp.assert_eq((SELECT string_agg(r, ',' ORDER BY r) FROM unnest(ARRAY['acube_app', 'acube_auth', 'acube_worker', 'acube_platform']) r
  WHERE has_function_privilege(r, 'app.find_google_account(text, text, text, text)', 'EXECUTE')), 'acube_auth', 'only the auth role finds a Google account');
SELECT pg_temp.assert_true(has_function_privilege('acube_app', 'app.google_domains_valid(text[])', 'EXECUTE'),
  'the app role, which writes the settings row, may run the list check (it reads no table)');
