-- =====================================================================
-- Down for 0767 (Monday digest back to 06:00 IST). Project: DPDP (P07)  Version: 0.3.0
-- Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
-- Purpose: put both Monday schedules back exactly as 0606 and 0654 set them:
--   digest "30 0 * * 1" (06:00 IST) and retries "30 1,3,6 * * 1".
-- =====================================================================
\set ON_ERROR_STOP on
begin;

select cron.alter_job(
  job_id := (select j.jobid from cron.job j where j.jobname = 'dpdp-monday-digest'),
  schedule := '30 0 * * 1'
);
select cron.alter_job(
  job_id := (select j.jobid from cron.job j where j.jobname = 'dpdp-monday-retry'),
  schedule := '30 1,3,6 * * 1'
);

commit;
