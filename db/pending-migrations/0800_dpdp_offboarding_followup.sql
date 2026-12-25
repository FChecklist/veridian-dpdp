-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-005   Date: 2026-12-25
-- Migration 0800. Apply AFTER 0798 (and after 0799 where that is applied). Status: NOT APPLIED to any live database.
--
-- Purpose: what an ended organisation leaves behind.
--   1. A billing e-mail opt-out is kept by the retention sweep.
--   2. An organisation that is ending or has ended is left out of the payment-due e-mail list.
--   3. A client that has ended its engagement no longer counts towards the firm; the link is kept as history.
--
-- Rollback (before rolling back 0798): db/pending-migrations/down/0800_dpdp_offboarding_followup.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
-- Give up rather than queue behind running work.
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.undo_exit(text)') is not null then
    raise exception 'Migration 0801 is applied: do not run 0800 again';
  end if;
end
$$;

create or replace function dpdp.retention_kept_tables()
returns text[]
language sql immutable
set search_path = ''
as $$ select array['event', 'access_log', 'daily_seal', 'organisation', 'org_offboarding', 'retention_run', 'retention_setting',
  'icp_run', 'ai_link_call', 'ai_suggestion_vote',
  'audit_org_policy', 'audit_event', 'audit_access_log', 'audit_chain_anchor', 'audit_chain_head_daily', 'audit_deletion_certificate',
  'audit_notice_sent', 'audit_notice_recipient', 'audit_stats_daily',
  'account', 'account_client', 'account_commission', 'subscription', 'payment', 'payment_attempt', 'partner_sale', 'billing_notice_sent',
  'terms_acceptance', 'billing_email_optout',
  'consent_campaign', 'principal_group', 'notice_version', 'notice_ack']::text[] $$;
revoke all on function dpdp.retention_kept_tables() from public, anon, authenticated;

-- The list is re-created from its current definition with one condition added, so nothing else in it is copied or edited.
do $do$
declare
  v_fn regprocedure := 'public.dpdp_billing_due_worklist(timestamptz,integer,boolean)';
  v_def text := pg_get_functiondef(v_fn);
  v_old constant text := $w$from dpdp.account a where not a.is_test$w$;
  v_new constant text := $w$from dpdp.account a where not a.is_test and not exists (select 1 from dpdp.org_offboarding f where f.org_id = a.org_id and f.state in ('exporting', 'deleted'))$w$;
begin
  if position(v_new in v_def) > 0 then return; end if;
  if position(v_old in v_def) = 0 then raise exception 'the expected line was not found in %', v_fn; end if;
  execute replace(v_def, v_old, v_new);
end
$do$;

create table if not exists dpdp.account_client_ended (
  client_org_id text not null,
  firm_org_id text not null,
  added_at timestamp not null,
  ended_at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
alter table dpdp.account_client_ended enable row level security;
revoke all on table dpdp.account_client_ended from public, anon, authenticated;

create or replace function dpdp.end_firm_client(p_client_org_id text)
returns void language sql volatile security definer set search_path = '' as $$
  with gone as (delete from dpdp.account_client c where c.client_org_id = p_client_org_id returning c.client_org_id, c.firm_org_id, c.added_at)
  insert into dpdp.account_client_ended (client_org_id, firm_org_id, added_at) select client_org_id, firm_org_id, added_at from gone
$$;
revoke all on function dpdp.end_firm_client(text) from public, anon, authenticated;

-- An owner ending the engagement, or an organisation that has been removed. An operator's ending that is still waiting changes nothing.
create or replace function dpdp.offboarding_ends_firm_client()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.state = 'exporting' and new.started_by = 'owner') or new.state = 'deleted' then
    perform dpdp.end_firm_client(new.org_id);
  end if;
  return new;
end
$$;
revoke all on function dpdp.offboarding_ends_firm_client() from public, anon, authenticated;
drop trigger if exists org_offboarding_ends_firm_client on dpdp.org_offboarding;
create trigger org_offboarding_ends_firm_client after insert or update on dpdp.org_offboarding
  for each row execute function dpdp.offboarding_ends_firm_client();

-- Endings that happened before this file.
select dpdp.end_firm_client(f.org_id) from dpdp.org_offboarding f
 where (f.state = 'exporting' and f.started_by = 'owner') or f.state = 'deleted';

commit;
