-- Why this file exists: P07 (DPDP), step DPDP-010, 2026-12-23.
-- Runs BEFORE migration 0767 (Monday digest moves to 09:00 IST) is applied. By now the reference chain has
-- called the stub cron.schedule from bootstrap.sql, so cron.job already holds the jobs that 0606 created:
-- the Monday digest and the daily legal-clock job.
-- The Monday RETRY job is different: 0654 only schedules it when the pg_cron and pg_net extensions exist,
-- and a stock test database has neither, so that call is skipped. This file therefore creates the retry job
-- here, using the exact schedule string that run-chain.sh read out of the 0654 file (psql variable
-- retry_before). Its command is a fixture marker: 0767 must not touch any job's command.
-- Then it takes a fingerprint of the whole cron.job table, so 0767_assertions.sql can compare before and after.
-- Test database only. Nothing is ever run on a schedule here.
\set ON_ERROR_STOP on

\if :{?retry_before}
\else
  do $$ begin raise exception 'FIXTURE FAILED: run-chain.sh did not pass -v retry_before=<the 0654 retry schedule>'; end $$;
\endif

create schema zz_pre0767;

-- What 0606 recorded must be what the reference file says (the old schedules 0767 moves from).
do $$ begin
  if (select schedule from cron.job where jobname = 'dpdp-monday-digest') is distinct from '30 0 * * 1' then
    raise exception 'FIXTURE FAILED: dpdp-monday-digest before 0767 is %, expected 30 0 * * 1 (0606)', (select schedule from cron.job where jobname = 'dpdp-monday-digest');
  end if;
  if (select schedule from cron.job where jobname = 'dpdp-legal-clocks') is distinct from '30 3 * * *' then
    raise exception 'FIXTURE FAILED: dpdp-legal-clocks before 0767 is %, expected 30 3 * * * (0606)', (select schedule from cron.job where jobname = 'dpdp-legal-clocks');
  end if;
end $$;

-- The retry job, from the 0654 schedule string.
select cron.schedule('dpdp-monday-retry', :'retry_before', 'select 1 /* fixture marker: stands in for the 0654 retry command */');

do $$ begin
  if (select schedule from cron.job where jobname = 'dpdp-monday-retry') is distinct from '30 1,3,6 * * 1' then
    raise exception 'FIXTURE FAILED: the 0654 retry schedule read by run-chain.sh is %, expected 30 1,3,6 * * 1', (select schedule from cron.job where jobname = 'dpdp-monday-retry');
  end if;
end $$;

-- Fingerprint of every job before 0767.
create table zz_pre0767.jobs_before as
  select jobid, jobname, schedule, command, active, database, username from cron.job;
