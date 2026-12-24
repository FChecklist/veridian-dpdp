-- Migration 0768 (P07 DPDP, app 0.3.2). Apply AFTER 0764, in the same release.
-- Status: NOT APPLIED. The owner applies it to the live database only after
-- approving the PR. Nothing in this file runs on its own.
--
-- What it does: removes INSERT, UPDATE and DELETE on dpdp.membership from the
-- app_runtime role. SELECT stays, because functions that read the table still need it.
--
-- Why: migration 0415 granted app_runtime SELECT, INSERT, UPDATE and DELETE on
-- dpdp.membership (db/reference-migrations-from-compliance-tracker/0415_dpdp_phase1_schema.sql:632-641).
-- 0415 left the table out of its row-level security list; 0721 switched it on with a
-- policy that lets app_runtime do everything, so the grant is the only limit. Without this change, a session running as
-- app_runtime could set its own membership to 'active' (UPDATE), or delete a
-- pending row and insert an active one (DELETE, then INSERT). The approval
-- rules live in the RPCs, and a direct write would skip them.
--
-- Why it is safe to remove: every function in the reference chain and in 0764
-- that writes dpdp.membership is SECURITY DEFINER, so it runs with the owner's
-- rights and does not use app_runtime's table grant. No SECURITY INVOKER
-- function writes the table, and no app or Edge Function code writes it directly.
-- Tests in db/tests/0764_invite_pending_approval.test.sql (section 15) check both
-- the denial and that the approval RPC still works as app_runtime.
--
-- Rollback: db/pending-migrations/down/0768_dpdp_membership_app_runtime_no_write.down.sql
-- restores the 0415 grant. The change is a revoke, so re-running this file is safe.

\set ON_ERROR_STOP on
begin;

revoke insert, update, delete on dpdp.membership from app_runtime;

commit;
