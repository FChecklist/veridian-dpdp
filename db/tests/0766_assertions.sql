-- Why this file exists: P07 (DPDP), step DPDP-009, 2026-12-23.
-- Assertions for migration 0766 (Grievance Officer designation). Run after 0766_pre_fixture.sql and after
-- 0766 has been applied (twice, to prove it can be re-run). It shows: the column exists, it is optional
-- (nullable, no default), the 2 to 120 character rule works, and the old rows are exactly as they were.
-- Each check raises an error when it fails; psql stops at the first one (ON_ERROR_STOP).
\set ON_ERROR_STOP on

-- 1. The column exists, is text, is nullable and has no default.
do $$
declare
  c record;
begin
  select * into c from information_schema.columns
   where table_schema = 'dpdp' and table_name = 'grievance_officer' and column_name = 'designation';
  if c.column_name is null then raise exception 'ASSERT FAILED: dpdp.grievance_officer.designation does not exist'; end if;
  if c.data_type is distinct from 'text' then raise exception 'ASSERT FAILED: designation is % not text', c.data_type; end if;
  if c.is_nullable is distinct from 'YES' then raise exception 'ASSERT FAILED: designation is not nullable'; end if;
  if c.column_default is not null then raise exception 'ASSERT FAILED: designation has a default (%)', c.column_default; end if;
end $$;

-- 2. Existing rows are unchanged: same number, designation empty, every original column identical.
do $$
declare
  v_before int;
  v_after int;
  v_diff int;
  v_filled int;
begin
  select count(*) into v_before from zz_pre0766.before;
  select count(*) into v_after from dpdp.grievance_officer where org_id = 'org_go';
  if v_before <> 2 or v_after <> v_before then
    raise exception 'ASSERT FAILED: officer rows changed in number (before %, after %)', v_before, v_after;
  end if;
  select count(*) into v_filled from dpdp.grievance_officer where org_id = 'org_go' and designation is not null;
  if v_filled <> 0 then
    raise exception 'ASSERT FAILED: % existing officer row(s) got a designation from the migration', v_filled;
  end if;
  -- Compare the old fingerprint with the row now, ignoring only the new column.
  select count(*) into v_diff
  from zz_pre0766.before b
  join dpdp.grievance_officer g on g.id = b.id
  where md5((to_jsonb(g) - 'designation')::text) is distinct from b.fp;
  if v_diff <> 0 then
    raise exception 'ASSERT FAILED: % existing officer row(s) differ from before 0766', v_diff;
  end if;
end $$;

-- 3. The length rule exists and works: empty is fine, 2 to 120 characters is fine, 1 and 121 are refused (23514).
do $$
declare
  v_state text;
begin
  if not exists (select 1 from pg_constraint where conrelid = 'dpdp.grievance_officer'::regclass and conname = 'grievance_officer_designation_length') then
    raise exception 'ASSERT FAILED: the designation length rule is missing';
  end if;
  -- (a) empty is allowed
  insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode) values ('go_new_null', 'org_go', 'Fixture Officer Three', 'officer.three@fixture.test', 'office_order');
  -- (b) a normal job title is allowed
  insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode, designation) values ('go_new_dir', 'org_go', 'Fixture Officer Four', 'officer.four@fixture.test', 'office_order', 'Director');
  -- (c) exactly 2 and exactly 120 characters are allowed
  insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode, designation) values ('go_new_2', 'org_go', 'Fixture Officer Five', 'officer.five@fixture.test', 'office_order', 'CA');
  insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode, designation) values ('go_new_120', 'org_go', 'Fixture Officer Six', 'officer.six@fixture.test', 'office_order', repeat('a', 120));
  -- (d) 1 and 121 characters are refused
  begin
    insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode, designation) values ('go_bad_1', 'org_go', 'Fixture Officer Seven', 'officer.seven@fixture.test', 'office_order', 'X');
    raise exception 'ASSERT FAILED: a 1-character designation was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into dpdp.grievance_officer (id, org_id, person_name, email, appointment_mode, designation) values ('go_bad_121', 'org_go', 'Fixture Officer Eight', 'officer.eight@fixture.test', 'office_order', repeat('a', 121));
    raise exception 'ASSERT FAILED: a 121-character designation was accepted';
  exception when check_violation then null;
  end;
  -- (e) the old rows are still untouched after all that
  if (select count(*) from dpdp.grievance_officer where id in ('go_old1', 'go_old2') and designation is null) <> 2 then
    raise exception 'ASSERT FAILED: an old officer row changed while the rule was tested';
  end if;
end $$;

-- Clean up: the test rows and the fingerprint schema.
delete from dpdp.grievance_officer where id in ('go_new_null', 'go_new_dir', 'go_new_2', 'go_new_120');
drop schema zz_pre0766 cascade;
