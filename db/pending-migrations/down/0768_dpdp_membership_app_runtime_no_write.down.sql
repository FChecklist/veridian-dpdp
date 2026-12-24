-- Rollback for 0768_dpdp_membership_app_runtime_no_write.sql (P07 DPDP, app 0.3.2).
-- Restores the grant that 0415 gave app_runtime on dpdp.membership:
-- SELECT, INSERT, UPDATE and DELETE. It changes no row.
--
-- Run it with psql, not in an SQL editor:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/down/0768_dpdp_membership_app_runtime_no_write.down.sql
-- Rolling this back removes the protection, so do it only if the owner decides to.
-- It does not need the 0764 rollback to run first, and the 0764 rollback does not
-- need this file to run first.
begin;

grant select, insert, update, delete on dpdp.membership to app_runtime;

commit;
