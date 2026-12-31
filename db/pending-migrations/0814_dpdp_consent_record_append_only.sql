-- Project DPDP. Migration 0814 (31 Dec 2026). Status: NOT APPLIED. The owner applies it after approving the PR.
--
-- What it does: removes UPDATE, DELETE and TRUNCATE on dpdp.consent_record (the record of each consent answer)
-- from the app_runtime and service_role roles. SELECT and INSERT stay.
--
-- Why: an answer or a withdrawal is meant to be added as a new row, never written over. Until now only the
-- functions followed that rule; the two app roles still held the right to change or remove rows.
--
-- What still removes rows, on purpose (with the table owner's rights, not these grants): deleting an
-- organisation or a consent campaign (ON DELETE CASCADE).
--
-- Rollback: db/pending-migrations/down/0814_dpdp_consent_record_append_only.down.sql
-- The change is a revoke, so re-running this file is safe.
\set ON_ERROR_STOP on
begin;

revoke update, delete, truncate on dpdp.consent_record from app_runtime, service_role;

commit;
