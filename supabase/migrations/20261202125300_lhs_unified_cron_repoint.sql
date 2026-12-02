-- Production cutover of existing 5-minute LHS battle importer ONLY.
-- Preconditions verified: staging and production live feed import 17, replay 0, no deletions.
-- Do not modify the two reminder jobs, user accounts, or historic battle records.
DO $body$
DECLARE active_job record;
BEGIN
 SELECT jobid,command,schedule,active INTO active_job
 FROM cron.job WHERE jobname='lhs-google-sheets-auto-battle-sync';
 IF NOT FOUND OR active_job.active IS DISTINCT FROM true OR active_job.schedule<>'*/5 * * * *' THEN
  RAISE EXCEPTION 'LHS_UNIFIED_CRON_PREFLIGHT_FAILED';
 END IF;
 IF active_job.command='select private.sync_unified_lhs_battles(false);' THEN RETURN; END IF;
 IF active_job.command<>'select private.sync_google_battles();' THEN
  RAISE EXCEPTION 'LHS_UNIFIED_CRON_UNEXPECTED_COMMAND';
 END IF;
 PERFORM cron.alter_job(active_job.jobid,command:='select private.sync_unified_lhs_battles(false);');
END;
$body$;
-- Existing old A/B importer function is deliberately retained for forensic read-only rollback evidence,
-- but is no longer referenced by this scheduled job. Do not restore it without fresh owner approval.