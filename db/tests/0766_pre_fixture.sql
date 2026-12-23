-- Why this file exists: P07 (DPDP), step DPDP-009, 2026-12-23.
-- Runs BEFORE migration 0766 (officer designation) is applied. It writes two "old" Grievance Officer
-- rows, as they were saved before the designation column existed, and takes a fingerprint of each.
-- 0766_assertions.sql then proves the migration left those rows exactly as they were.
-- Names and e-mail addresses are made-up fixtures on the reserved .test domain.
-- Test database only. The fingerprints are kept in schema zz_pre0766 (dropped by the assertions).
\set ON_ERROR_STOP on

create schema zz_pre0766;

insert into dpdp.organisation (id, name, slug, product) values ('org_go', 'Org Officer Fixture', 'org-officer-fixture', 'firm');

insert into dpdp.grievance_officer (id, org_id, person_name, email, phone, address, appointment_mode, resolution_ref, resolution_text, signatories, published_since, superseded_at) values
  ('go_old1', 'org_go', 'Fixture Officer One', 'officer.one@fixture.test', null, null, 'office_order', 'FIX-REF-1', 'Fixture resolution text', array['Fixture Signatory'], timestamp '2026-01-05 10:00', timestamp '2026-06-01 10:00'),
  ('go_old2', 'org_go', 'Fixture Officer Two', 'officer.two@fixture.test', '0000000000', 'Fixture address line', 'board_resolution', null, null, null, timestamp '2026-06-01 10:00', null);

-- Fingerprint of each old row, whole row as JSON.
create table zz_pre0766.before as
  select g.id, to_jsonb(g) as j, md5(to_jsonb(g)::text) as fp from dpdp.grievance_officer g where g.org_id = 'org_go';

-- Before 0766 the column must not exist, or "unchanged" would prove nothing.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'dpdp' and table_name = 'grievance_officer' and column_name = 'designation') then
    raise exception 'FIXTURE FAILED: dpdp.grievance_officer.designation already exists before 0766';
  end if;
end $$;
