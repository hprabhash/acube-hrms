-- Signing and inspection helpers for one test session (see _assertions.sql).

CREATE FUNCTION pg_temp.key_secret(p_kid text) RETURNS bytea
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_kid WHEN 'test1' THEN decode(repeat('11', 32), 'hex')
                    WHEN 'test2' THEN decode(repeat('22', 32), 'hex')
                    WHEN 'vec1'  THEN decode(repeat('11', 32), 'hex')
                    ELSE decode(repeat('33', 32), 'hex') END
$$;

CREATE FUNCTION pg_temp.sign(p_kid text, p_aid uuid, p_sub uuid, p_amr text, p_cv text, p_purpose text,
                             p_ctx text, p_iat bigint, p_exp bigint) RETURNS app.assertion
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE msg text := format('acube-assertion|v1|%s|%s|%s|%s|%s|acube-db|%s|%s|%s|%s',
                           p_kid, p_aid, p_sub, p_amr, p_cv, p_purpose, p_ctx, p_iat, p_exp);
BEGIN
  RETURN ROW(1, p_kid, p_aid, p_sub, p_amr, p_cv, 'acube-db', p_purpose, p_ctx, p_iat, p_exp,
             ext.hmac(convert_to(msg, 'UTF8'), pg_temp.key_secret(p_kid), 'sha256'))::app.assertion;
END
$$;

-- A fresh, valid assertion signed with the active test key, issued now for 60 seconds.
CREATE FUNCTION pg_temp.asrt(p_sub uuid, p_amr text, p_cv text, p_purpose text, p_ctx text,
                             p_kid text DEFAULT 'test1', p_iat_offset bigint DEFAULT 0, p_life bigint DEFAULT 60)
RETURNS app.assertion
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE t bigint := floor(extract(epoch FROM clock_timestamp()))::bigint + p_iat_offset;
BEGIN
  RETURN pg_temp.sign(p_kid, gen_random_uuid(), p_sub, p_amr, p_cv, p_purpose, p_ctx, t, t + p_life);
END
$$;

-- Current credential versions, read as the superuser.
CREATE FUNCTION pg_temp.pw_cv(p_user uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$ SELECT set_epoch::text FROM password_credentials WHERE user_id = p_user $$;
CREATE FUNCTION pg_temp.totp_cv(p_user uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$ SELECT confirmed_epoch::text FROM mfa_totp_factors WHERE user_id = p_user $$;
CREATE FUNCTION pg_temp.google_cv(p_user uuid) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$ SELECT linked_epoch::text FROM external_identities WHERE user_id = p_user $$;

-- Verification as the owner path (verify_assertion has no runtime grant).
CREATE FUNCTION pg_temp.verify(p_a app.assertion, p_purpose text, p_sub uuid, p_ctx text, p_step boolean DEFAULT false)
RETURNS boolean
LANGUAGE sql SECURITY DEFINER AS $$ SELECT (app.verify_assertion(p_a, p_purpose, p_sub, p_ctx, p_step)).ok $$;

-- The signing service computes the link_google context; a runtime role cannot call app.google_ctx.
CREATE FUNCTION pg_temp.gctx(p_issuer text, p_subject text) RETURNS text
LANGUAGE sql SECURITY DEFINER AS $$ SELECT app.google_ctx(p_issuer, p_subject) $$;
