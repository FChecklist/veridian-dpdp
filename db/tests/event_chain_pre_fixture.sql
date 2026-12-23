-- Why this file exists: P07 (DPDP), step DPDP-013, 2026-12-23.
-- Runs BEFORE migrations 0764 to 0769 are applied. It writes "old" History (dpdp.event) rows the way the
-- app wrote them before the fix that keeps e-mail addresses out of events: each row carries a made-up
-- e-mail address in its text. Rows are written through the real writer (public.dpdp__append_event), so
-- the hash chain is valid. The owner's decision D-EVENT is that these rows stay exactly as they are and
-- any correction is a NEW event. event_chain_preserved.test.sql proves 0764 to 0769 did not touch them.
-- All e-mail addresses are made-up fixtures on the reserved .test domain.
-- Test database only. The fingerprints of the seeded rows are kept in schema zz_chain (dropped later).
\set ON_ERROR_STOP on

create schema zz_chain;

insert into dpdp.organisation (id, name, slug, product) values
  ('org_evchain', 'Org Event Chain Fixture', 'org-event-chain-fixture', 'firm'),
  ('org_evchain2', 'Org Event Chain Two Fixture', 'org-event-chain-two-fixture', 'firm');

-- Four old rows in org_evchain, two in org_evchain2 (a second chain, to show chains stay separate).
-- The kinds are real old kinds that wrote an e-mail address (0604 / 0609); none of them is a kind that
-- the 0764 test scans, so this fixture does not disturb that test.
select public.dpdp__append_event('org_evchain', null, 'old.person.one@fixture.test', 'membership_first_visit_acknowledged',
  'old.person.one@fixture.test saw their DPDP jobs for the first time');
select public.dpdp__append_event('org_evchain', null, 'old.person.two@fixture.test', 'membership_first_visit_acknowledged',
  'old.person.two@fixture.test saw their DPDP jobs for the first time');
select public.dpdp__append_event('org_evchain', null, 'old.owner@fixture.test', 'organisation_owner_confirmed',
  'old.owner@fixture.test confirmed the list their CA set up');
select public.dpdp__append_event('org_evchain', null, 'old.person.one@fixture.test', 'membership_said_not_me',
  'old.person.one@fixture.test said this isn''t them', 'fixture detail with old.detail@fixture.test');
select public.dpdp__append_event('org_evchain2', null, 'old.other@fixture.test', 'membership_first_visit_acknowledged',
  'old.other@fixture.test saw their DPDP jobs for the first time');
select public.dpdp__append_event('org_evchain2', null, 'old.other@fixture.test', 'organisation_owner_confirmed',
  'old.other@fixture.test confirmed the list their CA set up');

-- Fingerprint of every seeded row: the whole row as JSON, plus its hash. Taken now, before any pending migration.
create table zz_chain.seeded as
  select e.id, e.org_id, e.hash, e.prev_hash, e.occurred_at, md5(to_jsonb(e)::text) as fp, to_jsonb(e) as j
  from dpdp.event e where e.org_id in ('org_evchain', 'org_evchain2');

-- The chain must be valid before the migrations, or "still valid afterwards" would prove nothing.
do $$
declare
  r jsonb;
begin
  r := dpdp.icp_chain_check('org_evchain');
  if (r ->> 'intact') is distinct from 'true' or (r ->> 'events') is distinct from '4' then
    raise exception 'FIXTURE FAILED: the seeded chain for org_evchain is not intact before the migrations: %', r;
  end if;
  r := dpdp.icp_chain_check('org_evchain2');
  if (r ->> 'intact') is distinct from 'true' or (r ->> 'events') is distinct from '2' then
    raise exception 'FIXTURE FAILED: the seeded chain for org_evchain2 is not intact before the migrations: %', r;
  end if;
end $$;
