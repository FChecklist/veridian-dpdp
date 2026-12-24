-- Why this file exists: P07 (DPDP), step DPDP-010, 2026-12-23.
-- Assertions for migration 0767 (Monday digest moves from 06:00 IST to 09:00 IST). Run after
-- 0767_pre_fixture.sql and after 0767 has been applied (twice, to prove it can be re-run).
-- It compares the schedule strings and the whole cron.job table before and after, and checks that
--   - the Monday digest is now '35 3 * * 1' and the Monday retry is now '30 4,6,9 * * 1',
--   - only those two schedules changed: the daily legal-clock job and every other job row is identical,
--   - no job command, job id or job name changed, and no job was added or removed.
-- At the end it prints a NOTICE if any other job fires in the same minute as the new Monday digest (DPDP-011).
-- Each check raises an error when it fails; psql stops at the first one (ON_ERROR_STOP).
\set ON_ERROR_STOP on

-- 1. The two moved schedules, written exactly.
do $$ begin
  if (select schedule from cron.job where jobname = 'dpdp-monday-digest') is distinct from '35 3 * * 1' then
    raise exception 'ASSERT FAILED: dpdp-monday-digest schedule is %, expected 35 3 * * 1', (select schedule from cron.job where jobname = 'dpdp-monday-digest');
  end if;
  if (select schedule from cron.job where jobname = 'dpdp-monday-retry') is distinct from '30 4,6,9 * * 1' then
    raise exception 'ASSERT FAILED: dpdp-monday-retry schedule is %, expected 30 4,6,9 * * 1', (select schedule from cron.job where jobname = 'dpdp-monday-retry');
  end if;
end $$;

-- 2. The daily legal-clock job is not changed: its whole row equals the row before, and the schedule is still daily 03:30 UTC.
do $$
declare
  b record;
  a record;
begin
  select * into b from zz_pre0767.jobs_before where jobname = 'dpdp-legal-clocks';
  select jobid, jobname, schedule, command, active, database, username into a from cron.job where jobname = 'dpdp-legal-clocks';
  if b.jobid is null or a.jobid is null then
    raise exception 'ASSERT FAILED: the dpdp-legal-clocks job is missing (before %, after %)', b.jobid, a.jobid;
  end if;
  if row(a.jobid, a.jobname, a.schedule, a.command, a.active, a.database, a.username)
     is distinct from row(b.jobid, b.jobname, b.schedule, b.command, b.active, b.database, b.username) then
    raise exception 'ASSERT FAILED: the dpdp-legal-clocks row changed. before=% after=%', row_to_json(b), row_to_json(a);
  end if;
  if a.schedule is distinct from '30 3 * * *' then
    raise exception 'ASSERT FAILED: the dpdp-legal-clocks schedule is %, expected 30 3 * * *', a.schedule;
  end if;
end $$;

-- 3. Only the two schedules changed. Every job id, name and command is as before; no job added or removed;
--    every job other than the digest and the retry is identical, column for column.
do $$
declare
  v_before int;
  v_after int;
  v_diff int;
begin
  select count(*) into v_before from zz_pre0767.jobs_before;
  select count(*) into v_after from cron.job;
  if v_before <> v_after then
    raise exception 'ASSERT FAILED: the number of jobs changed (before %, after %)', v_before, v_after;
  end if;
  select count(*) into v_diff
  from zz_pre0767.jobs_before b
  full join cron.job a on a.jobid = b.jobid
  where (b.jobid is null or a.jobid is null
         or a.jobname is distinct from b.jobname
         or a.command is distinct from b.command
         or a.active is distinct from b.active
         or a.database is distinct from b.database
         or a.username is distinct from b.username
         or (a.schedule is distinct from b.schedule and b.jobname not in ('dpdp-monday-digest', 'dpdp-monday-retry')));
  if v_diff <> 0 then
    raise exception 'ASSERT FAILED: % job row(s) changed in a column other than the two Monday schedules', v_diff;
  end if;
  -- And the two moved jobs really did change schedule (so the run was not a no-op).
  if (select count(*) from zz_pre0767.jobs_before b join cron.job a on a.jobid = b.jobid
       where b.jobname in ('dpdp-monday-digest', 'dpdp-monday-retry') and a.schedule is distinct from b.schedule) <> 2 then
    raise exception 'ASSERT FAILED: the digest and the retry did not both change schedule';
  end if;
end $$;

-- 4. The "before" strings are the ones the reference files say, so the comparison above starts from the real old state.
do $$ begin
  if (select schedule from zz_pre0767.jobs_before where jobname = 'dpdp-monday-digest') is distinct from '30 0 * * 1' then
    raise exception 'ASSERT FAILED: the digest schedule before 0767 was not 30 0 * * 1';
  end if;
  if (select schedule from zz_pre0767.jobs_before where jobname = 'dpdp-monday-retry') is distinct from '30 1,3,6 * * 1' then
    raise exception 'ASSERT FAILED: the retry schedule before 0767 was not 30 1,3,6 * * 1';
  end if;
end $$;

-- 5. The retries stay one, three and six clock hours after the digest, on the same weekday.
--    (Old: digest 00:30, retries 01:30, 03:30, 06:30. New: digest 03:35, retries 04:30, 06:30, 09:30.)
do $$
declare
  d text[];
  r text[];
  d_hour int;
  r_hours int[];
begin
  select string_to_array(schedule, ' ') into d from cron.job where jobname = 'dpdp-monday-digest';
  select string_to_array(schedule, ' ') into r from cron.job where jobname = 'dpdp-monday-retry';
  if d[3] is distinct from r[3] or d[4] is distinct from r[4] or d[5] is distinct from r[5] then
    raise exception 'ASSERT FAILED: digest and retry are not on the same weekday pattern (% vs %)', d, r;
  end if;
  d_hour := d[2]::int;
  select array_agg(h::int - d_hour order by h::int) into r_hours from unnest(string_to_array(r[2], ',')) as h;
  if r_hours is distinct from array[1, 3, 6] then
    raise exception 'ASSERT FAILED: the retries are % hours after the digest, expected {1,3,6}', r_hours;
  end if;
end $$;

-- 5b. The new digest minute does not collide with the daily legal-clock job (03:30 UTC).
do $$ begin
  if exists (select 1 from cron.job d, cron.job l where d.jobname = 'dpdp-monday-digest' and l.jobname = 'dpdp-legal-clocks'
             and split_part(d.schedule, ' ', 1) = split_part(l.schedule, ' ', 1) and split_part(d.schedule, ' ', 2) = split_part(l.schedule, ' ', 2)) then
    raise exception 'ASSERT FAILED: the Monday digest fires in the same minute as dpdp-legal-clocks';
  end if;
end $$;

-- 6. DPDP-011 finding, printed as a NOTICE (it does not fail the run, and the schedule is not changed here):
--    any other job that fires at the same minute as the new Monday digest. Only jobs the stub recorded are
--    seen; jobs that 0667, 0734 and others schedule behind an extension check are not in this test database.
do $$
declare
  j record;
  d text[];
begin
  select string_to_array(schedule, ' ') into d from cron.job where jobname = 'dpdp-monday-digest';
  for j in
    select jobname, schedule from cron.job
    where jobname <> 'dpdp-monday-digest'
      and split_part(schedule, ' ', 1) = d[1] and split_part(schedule, ' ', 2) = d[2]
      and split_part(schedule, ' ', 3) = '*' and split_part(schedule, ' ', 4) = '*'
      and split_part(schedule, ' ', 5) in ('*', d[5])
  loop
    raise notice 'FINDING DPDP-011: job % (schedule %) fires in the same minute as the new Monday digest (%) on Mondays', j.jobname, j.schedule, d;
  end loop;
end $$;

drop schema zz_pre0767 cascade;
