-- Rollback for 0816. The app treats a missing function as "no waiting request". Changes no row.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_my_pending_requests();
commit;
