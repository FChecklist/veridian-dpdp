-- Pending rows for the rollback guard check (full mode only, run-chain.sh).
-- Runs after 0764_rollback_fixture.sql (which creates org_rb1 and org_rb2) and
-- BEFORE the rollback. The rollback's step 0 must stop on these rows with
-- SQLSTATE P0001. run-chain.sh then runs 0764_rollback_guard_clear.sql, which
-- turns them into revoked rows, so the real rollback sees no pending rows.
--   rb_guard_staff: a pending staff request in org_rb2.
--   rb_guard_owner: a pending owner invitation in org_rb1.
insert into dpdp.identity (id, primary_email) values
  ('rb_guard_staff_id', 'rb-guard-staff@x.test'),
  ('rb_guard_owner_id', 'rb-guard-owner@x.test');
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('rb_guard_staff', 'rb_guard_staff_id', 'org_rb2', 'staff', 'invited', 'pending'),
  ('rb_guard_owner', 'rb_guard_owner_id', 'org_rb1', 'owner', 'invited', 'pending');
