-- Down for 0769 (grievance officer target, 30 days set by the database). Project: DPDP (P07)  Version: 0.4.0
-- Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
-- Removes the trigger, its function and the officer_target_at column. received_at is NOT dropped
-- (on the live project it belongs to drizzle/0762). No grievance row is deleted.
\set ON_ERROR_STOP on
begin;

drop trigger if exists grievance_officer_target_30_days on dpdp.grievance;
drop function if exists dpdp.grievance_officer_target_30_days();
alter table dpdp.grievance drop column if exists officer_target_at;

commit;
