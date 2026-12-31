-- Rollback for 0814. Restores the UPDATE and DELETE that 0415 granted (0415 never granted TRUNCATE). Changes no row.
\set ON_ERROR_STOP on
begin;

grant update, delete on dpdp.consent_record to app_runtime, service_role;

commit;
