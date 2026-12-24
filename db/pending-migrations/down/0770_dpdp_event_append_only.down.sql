-- Rollback for 0770_dpdp_event_append_only.sql (P07 DPDP).
-- Restores the UPDATE and DELETE that 0415 granted on dpdp.event. 0415 never granted TRUNCATE, so none is added.
-- It changes no row. Rolling this back removes the D-EVENT protection, so do it only if the owner decides to.
\set ON_ERROR_STOP on
begin;

grant update, delete on dpdp.event to app_runtime, service_role;

commit;
