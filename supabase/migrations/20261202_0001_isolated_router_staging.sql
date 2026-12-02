-- ONLY run against a verified separate, no-charge, isolated STAGING project.
-- NEVER run on emotjrrpoktufxnenmjy, uapqewolovgbbhemmphb, btmccipybfkpzzajndhp.
BEGIN;
CREATE TABLE IF NOT EXISTS public.unified_router_staging_rows (
 target_system text NOT NULL CHECK(target_system IN ('G4_HUB','LHS_CRM')),
 source_domain text NOT NULL CHECK(source_domain IN ('LHS_BATTLE','JT_BATTLE')),
 record_key text NOT NULL,
 source_ref text NOT NULL,
 row_hash text NOT NULL CHECK(row_hash ~ '^[0-9a-f]{64}$'),
 payload jsonb NOT NULL,
 last_staged_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(target_system,source_domain,record_key),
 CONSTRAINT staging_domain_target CHECK (source_domain <> 'JT_BATTLE' OR target_system='G4_HUB')
);
ALTER TABLE public.unified_router_staging_rows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.unified_router_staging_rows FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.unified_router_staging_rows TO service_role;
COMMIT;