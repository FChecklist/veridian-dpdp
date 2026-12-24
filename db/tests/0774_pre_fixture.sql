-- DPDP-048: an organisation with jobs made before 0774, so it has no starter list. Test database only.
\set ON_ERROR_STOP on
insert into dpdp.organisation (id, name, slug, product) values ('org_bf', 'Backfill Fixture', 'backfill-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_bf', 'bf-owner@fixture.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_bf', 'id_bf', 'org_bf', 'owner', 'created');
select public.dpdp__instantiate_obligations('org_bf', 'id_bf') > 0 as bf_jobs;
