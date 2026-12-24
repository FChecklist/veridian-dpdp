-- Migration 0770 (P07 DPDP). Apply AFTER 0769.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- What it does: removes UPDATE, DELETE and TRUNCATE on dpdp.event (the History record) from the
-- app_runtime and service_role roles. SELECT and INSERT stay, so History is still read and written.
--
-- Why: owner decision D-EVENT says old History rows are never changed; a correction is a new event.
-- Migration 0415 granted both roles UPDATE and DELETE, so that rule was not enforced (finding F-1).
--
-- What still changes rows, on purpose (both run with the table owner's rights, not these grants):
--   * dpdp.erase_person (0752) is SECURITY DEFINER and clears actor_identity_id, which is in no hash.
--   * deleting an organisation (retention 0724, test purge 0735) removes its events by ON DELETE CASCADE.
--
-- Rollback: db/pending-migrations/down/0770_dpdp_event_append_only.down.sql
-- The change is a revoke, so re-running this file is safe.

\set ON_ERROR_STOP on
begin;

revoke update, delete, truncate on dpdp.event from app_runtime, service_role;

commit;
