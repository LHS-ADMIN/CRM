-- Switch existing reminder jobs from retired A/B battles to the approved unified LHS feed.
-- New functions tested in an explicit ROLLBACK transaction (2 creator reminders, 1 manager alert).
-- Preserve same job IDs, schedules, and enabled flags.
DO $body$
DECLARE day_job record; manager_job record;
BEGIN
 SELECT jobid,command,schedule,active INTO day_job FROM cron.job
 WHERE jobname='lhs-battle-reminder-notifications';
 SELECT jobid,command,schedule,active INTO manager_job FROM cron.job
 WHERE jobname='lhs-battle-unconfirmed-48h';
 IF day_job.jobid IS NULL OR manager_job.jobid IS NULL
    OR day_job.active IS DISTINCT FROM true OR manager_job.active IS DISTINCT FROM true
    OR day_job.schedule<>'*/5 * * * *' OR manager_job.schedule<>'*/10 * * * *'
 THEN RAISE EXCEPTION 'UNIFIED_REMINDERS_PREFLIGHT_FAILED'; END IF;
 IF day_job.command NOT IN ('select private.create_due_battle_notifications();',
                            'select private.create_due_unified_battle_notifications();')
 OR manager_job.command NOT IN ('select private.create_unconfirmed_battle_alerts();',
                               'select private.create_unconfirmed_unified_battle_alerts();')
 THEN RAISE EXCEPTION 'UNIFIED_REMINDERS_UNEXPECTED_COMMAND'; END IF;
 PERFORM cron.alter_job(day_job.jobid,command:='select private.create_due_unified_battle_notifications();');
 PERFORM cron.alter_job(manager_job.jobid,command:='select private.create_unconfirmed_unified_battle_alerts();');
END $body$;