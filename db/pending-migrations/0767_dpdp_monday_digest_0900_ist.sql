-- =====================================================================
-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.3.0   Change ID: CHG-DPDP-20261221-001
-- Date: 2026-12-21   Batch: BRD batch 1, item 4 (Monday run at 09:00 IST)
-- Purpose: move the weekly Monday digest from 06:00 IST to just after 09:00 IST
--   (BRD: 09:00). The cron expression becomes "35 3 * * 1", 09:05 IST (today it
--   is "30 0 * * 1", 06:00 IST). Not 03:30 UTC: dpdp-legal-clocks runs then.
--
-- The retry job must move too. "dpdp-monday-retry" (0654) fires at
--   01:30, 03:30 and 06:30 UTC on Mondays (07:00, 09:00, 12:00 IST). It runs
--   the digest again only if this week's run is not done. If only the digest
--   moved, the 01:30 UTC retry would send the digest at 07:00 IST, before the
--   09:00 slot. So the retries move to 04:30, 06:30 and 09:30 UTC
--   (10:00, 12:00 and 15:00 IST): about one, three and six hours after the
--   digest, as before.
--
-- STATUS: PROPOSED. DO NOT APPLY. Owner decision and owner action only.
--   Nothing in this batch runs it. Before applying, check (1) the digest's
--   "done this week" check still uses the Monday week key, (2) the owner has
--   accepted the 09:00 slot, and (3) the operator daily digest and legal-clock
--   job (03:30 UTC daily, 09:00 IST, 0606) are still wanted at their times.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

-- Guard: the file stops here unless the owner's yes is passed in: psql -v owner_approved_0767=1 -f <this file>
\if :{?owner_approved_0767}
\else
do $guard$ begin raise exception '0767 is a proposal: run it only after the owner says yes, with -v owner_approved_0767=1'; end $guard$;
\endif

-- alter_job changes only the schedule. The job's command is not touched.
-- If a job name is missing, the subquery returns null and the run stops
-- here (ON_ERROR_STOP), so nothing is changed half-way.
select cron.alter_job(
  job_id := (select j.jobid from cron.job j where j.jobname = 'dpdp-monday-digest'),
  schedule := '35 3 * * 1'
);
select cron.alter_job(
  job_id := (select j.jobid from cron.job j where j.jobname = 'dpdp-monday-retry'),
  schedule := '30 4,6,9 * * 1'
);

commit;
