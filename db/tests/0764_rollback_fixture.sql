-- Test data for the 0764 rollback round trip (full mode only, in run-chain.sh).
-- Runs BEFORE the rollback, so the rollback has codes to act on. It leaves no
-- pending rows (the rollback guard would stop on those).
--   org_rb1: an expired (revoked) code. The rollback must delete it.
--   org_rb2: a live code. The rollback keeps it, and the old join then accepts it.
insert into dpdp.organisation (id, name, slug, product) values
  ('org_rb1', 'Rollback one', 'rollback-one', 'firm'),
  ('org_rb2', 'Rollback two', 'rollback-two', 'firm');

insert into dpdp.org_invite (org_id, code, expires_at) values
  ('org_rb1', 'REVOKED1', (clock_timestamp() at time zone 'UTC') - interval '1 day'),
  ('org_rb2', 'LIVEROLL', (clock_timestamp() at time zone 'UTC') + interval '7 days');
