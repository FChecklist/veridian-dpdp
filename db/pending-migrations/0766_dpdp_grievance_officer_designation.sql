-- =====================================================================
-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.3.0   Change ID: CHG-DPDP-20261221-001
-- Date: 2026-12-21   Batch: BRD batch 1, item 2 (Grievance Officer designation)
-- Purpose: add a "designation" (the officer's job title, for example
--   "Director" or "Founder") to the Grievance Officer record, because the
--   policy must say who the officer is, not only a name.
-- STATUS: PROPOSED, NOT APPLIED. The owner runs this file in one transaction.
--   The column is optional (empty is allowed). Existing rows stay as they are.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

-- 1. The new column. Optional, so no existing officer row is affected.
alter table dpdp.grievance_officer add column if not exists designation text;

-- 2. A sanity limit: when a designation is given, it is 2 to 120 characters.
--    Wrapped so that running this file twice does not fail on the second run.
do $$ begin
  alter table dpdp.grievance_officer
    add constraint grievance_officer_designation_length
    check (designation is null or char_length(designation) between 2 and 120);
exception when duplicate_object then null; end $$;

commit;
