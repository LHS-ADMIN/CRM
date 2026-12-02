-- Candidate for isolated LHS staging only; not applied to production.
-- Leave legacy public.battles, its A/B constraints, and all active pg_cron unchanged.
-- New league-free table has NO league column and NO replaceSource/delete semantics.
BEGIN;
CREATE TABLE IF NOT EXISTS public.unified_battles (
 record_key text PRIMARY KEY,
 source_spreadsheet_id text NOT NULL CHECK (source_spreadsheet_id='1UFy-feoxpZAK3tb2cX2OmDS3iBXBD_nRn31iZX70Pqw'),
 source_feed_gid bigint NOT NULL CHECK (source_feed_gid=310799165),
 source_ref text NOT NULL,
 battle_date date NOT NULL,
 time_et char(5) NOT NULL CHECK (time_et ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 time_zone text NOT NULL DEFAULT 'America/New_York' CHECK(time_zone='America/New_York'),
 creator_handle text NOT NULL,
 opponent_handle text NOT NULL,
 opponent_network text NOT NULL DEFAULT '',
 diamond_average text NOT NULL DEFAULT '',
 power_up text NOT NULL DEFAULT '',
 confirmation_raw text NOT NULL DEFAULT '',
 confirmation_state text NOT NULL DEFAULT 'pending' CHECK (confirmation_state IN ('pending','confirmed')),
 row_hash text NOT NULL CHECK (row_hash ~ '^[0-9a-f]{64}$'),
 synced_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT lhs_source_identity CHECK (record_key LIKE source_spreadsheet_id||':'||source_feed_gid::text||':%')
);
ALTER TABLE public.unified_battles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.unified_battles FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.unified_battles TO service_role;
COMMIT;