-- =====================================================================
-- Down for 0766 (Grievance Officer designation). Project: DPDP (P07)  Version: 0.3.0
-- Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
-- Purpose: remove the designation column and its length rule.
-- Limit: any designation typed in after 0766 was applied is lost. The name,
--   email and every other officer field are untouched.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

alter table dpdp.grievance_officer drop constraint if exists grievance_officer_designation_length;
alter table dpdp.grievance_officer drop column if exists designation;

commit;
