-- Migration 00159 (Z-26g; owner decision D-18 (8), 2026-12-20, with D-10; KL-106): the leave-travel
-- block and the year-end payout of unused benefits, per claim type, both off until the adviser
-- configures the tax-free benefit types. Nothing is turned on here.
--   1. claim_types.block_journeys, block_years and block_start: at most block_journeys claims of
--      the type in each block of block_years calendar years counted from block_start (for leave
--      travel, two journeys in the 2026 to 2029 block: Income-tax Act 2025 Schedule III, which
--      corresponds to s.10(5) of the 1961 Act and Rule 2B; research 2026-12-15, secondary sources).
--      Null block_journeys (every type, by default): no block. The API refuses a claim beyond it.
--   2. claim_types.pay_unused: a benefit type with a yearly limit whose unused part of the tax year
--      is paid with the tax year's last monthly run (March), as taxable pay that is not wages. Off
--      by default. The payout is the limit, in proportion to the months of the tax year the person
--      was employed, less what they claimed of the type in that year (rejected, withdrawn and sent
--      back claims aside); never below nil (engineering default, for the adviser to confirm).
-- Both are part of the claims area, so each change is a version, audited and lockable (00079).

-- +goose Up
ALTER TABLE claim_types
  ADD COLUMN block_journeys smallint CHECK (block_journeys BETWEEN 1 AND 10),
  ADD COLUMN block_years smallint NOT NULL DEFAULT 4 CHECK (block_years BETWEEN 1 AND 10),
  ADD COLUMN block_start smallint NOT NULL DEFAULT 2026 CHECK (block_start BETWEEN 1986 AND 2100),
  ADD COLUMN pay_unused boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT claim_types_pay_unused CHECK (NOT pay_unused OR (claim_group = 'benefit' AND limit_period = 'year'));
COMMENT ON COLUMN claim_types.block_journeys IS 'At most this many claims of the type in each block of block_years calendar years from block_start (Z-26g, D-18 (8); leave travel: two journeys a block, Schedule III / s.10(5), Rule 2B). Null: no block (the default, until the adviser configures it).';
COMMENT ON COLUMN claim_types.block_years IS 'The length of the journey block in calendar years (4 for leave travel).';
COMMENT ON COLUMN claim_types.block_start IS 'The first year of a block; blocks run on from it (2026: the 2026 to 2029 block).';
COMMENT ON COLUMN claim_types.pay_unused IS 'The unused part of the yearly limit is paid with the tax year''s last monthly run, taxable and not wages (Z-26g, D-18 (8)). Benefit types with a yearly limit only; off by default.';
GRANT INSERT (block_journeys, block_years, block_start, pay_unused), UPDATE (block_journeys, block_years, block_start, pay_unused) ON claim_types TO acube_app;

-- +goose Down
-- LOCAL TEST TEARDOWN ONLY (fix-forward in production). Same guard as 00008.
-- +goose StatementBegin
DO $$
BEGIN
  IF current_database() !~ '^(acube_test(_[a-z0-9_]+)?|acube_attack_baseline)$'
     OR NOT (inet_server_addr() IS NULL OR inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1') THEN
    RAISE EXCEPTION '00159 Down is for local test databases only';
  END IF;
END
$$;
-- +goose StatementEnd
REVOKE INSERT (block_journeys, block_years, block_start, pay_unused), UPDATE (block_journeys, block_years, block_start, pay_unused) ON claim_types FROM acube_app;
ALTER TABLE claim_types DROP CONSTRAINT claim_types_pay_unused,
  DROP COLUMN pay_unused, DROP COLUMN block_start, DROP COLUMN block_years, DROP COLUMN block_journeys;
