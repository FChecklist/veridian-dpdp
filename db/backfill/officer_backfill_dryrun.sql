-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24   Plan step DPDP-039.
-- DRY RUN, COUNTS ONLY. Organisations with an officer in the account profile but no current Grievance Officer row.
-- It selects no name and no e-mail, and it runs in a read-only transaction, so it cannot write.
--   psql "$URL" -v ON_ERROR_STOP=1 -f db/backfill/officer_backfill_dryrun.sql
\set ON_ERROR_STOP on
begin transaction read only;
select count(*) as organisations_to_review,
       count(*) filter (where p.dpo_name is not null and p.dpo_email is not null) as with_name_and_email,
       count(*) filter (where p.dpo_name is null or p.dpo_email is null) as with_only_one
from dpdp.account_profile p
where (p.dpo_name is not null or p.dpo_email is not null)
  and not exists (select 1 from dpdp.grievance_officer g where g.org_id = p.org_id and g.superseded_at is null);
rollback;
