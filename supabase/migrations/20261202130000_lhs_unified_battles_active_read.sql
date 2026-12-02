-- Read-only access to approved, league-free LHS battle feed for active CRM accounts.
-- Reuse the EXACT existing read authorization predicate from public.battles.
-- Anonymous clients cannot read it, and authenticated clients cannot mutate it.
GRANT SELECT ON public.unified_battles TO authenticated;
DO $body$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public'
      AND tablename='unified_battles' AND policyname='unified_battles_active_account_read') THEN
  EXECUTE 'CREATE POLICY unified_battles_active_account_read ON public.unified_battles
   FOR SELECT TO authenticated USING (private.is_active_user())';
 END IF;
END;
$body$;
REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON public.unified_battles FROM authenticated,anon;
REVOKE ALL ON public.unified_battles FROM anon;