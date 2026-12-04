-- LHS Battle Alerts now report only real time or known-opponent changes.
-- Preserve the separate day-before and one-hour creator battle REMINDER job.
-- Disable (do not delete) the manager-only unconfirmed-within-48h alert job.
DO $scope$
DECLARE target_job bigint;
BEGIN
 SELECT jobid INTO target_job FROM cron.job
 WHERE jobname='lhs-battle-unconfirmed-48h';
 IF target_job IS NULL THEN
  RAISE EXCEPTION 'Expected existing 48-hour unconfirmed job missing — no change';
 END IF;
 PERFORM cron.alter_job(job_id => target_job, active => false);
END
$scope$;
