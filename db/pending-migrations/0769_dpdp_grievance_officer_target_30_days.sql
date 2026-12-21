-- =====================================================================
-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.4.0   Change ID: CHG-DPDP-20261221-001
-- Date: 2026-12-21   Batch: BRD batch 1, item 3, fix round 2 (audit M2: server-side 30-day target)
-- Purpose: the internal grievance officer target is 30 days after the
--   grievance arrived, and the DATABASE sets it. Before this file only the
--   browser code computed the 30 days, and a direct call could send any date.
--   Now dpdp.grievance.officer_target_at is worked out by a trigger from
--   received_at + 30 days on every insert and on every change to received_at
--   or officer_target_at, so no caller can store a longer period.
--   This is NOT the statutory clock: officer_due_at (90 days, Rule 14(3)) is untouched.
--
-- STATUS: PROPOSED, NOT APPLIED. The owner runs this file, in one transaction.
-- Not in this repo: the live function public.dpdp_icp_request_log (drizzle/0762 in
--   compliance-tracker). It ignores the officerDueOn the browser sends, so a
--   date sent by a caller has no effect on this column. A shorter date is not
--   honoured until that function is changed there; the 30-day cap is.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

-- received_at is added by drizzle/0762 on the live project; this keeps a fresh test database the same.
alter table dpdp.grievance add column if not exists received_at timestamp;
alter table dpdp.grievance add column if not exists officer_target_at timestamp;

create or replace function dpdp.grievance_officer_target_30_days()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Whatever the caller wrote in officer_target_at is replaced: the target is always arrival + 30 days.
  new.officer_target_at := case when new.received_at is null then null else new.received_at + interval '30 days' end;
  return new;
end
$$;

drop trigger if exists grievance_officer_target_30_days on dpdp.grievance;
create trigger grievance_officer_target_30_days
  before insert or update of received_at, officer_target_at on dpdp.grievance
  for each row execute function dpdp.grievance_officer_target_30_days();

-- Fill the target for grievances that already exist (the trigger runs on this update).
update dpdp.grievance set officer_target_at = received_at where received_at is not null;

commit;
