-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
-- Migration 0783 (plan steps DPDP-061, DPDP-063, DPDP-071). Apply AFTER 0782.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: the DRY RUN record of the e-mail about a decision. Recipients: only the people who answered that they hold that line, and only
-- addresses on dpdp.mail_allowlist. One row per decision and person. Nothing here sends an e-mail.
--
-- Rollback: db/pending-migrations/down/0783_dpdp_decision_email.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.email_send drop constraint if exists email_send_kind_check;
alter table dpdp.email_send add constraint email_send_kind_check
  check (kind in ('monday_digest', 'escalation', 'leak_clock', 'rights_clock', 'statutory', 'invoice', 'owner_invite', 'decision', 'weekly_history'));

-- 'weekly_history' (0784) is listed here too, so that running these files again over recorded rows does not fail.
-- One row per (live decision, holder) that has no record yet.
create or replace function public.dpdp_decision_email_due()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('decisionId', d.id, 'membershipId', m.id, 'orgName', o.name, 'itemName', i.name,
      'action', d.action, 'link', d.link, 'toEmail', ie.email,
      'allowlisted', exists (select 1 from dpdp.mail_allowlist al where al.email_lower = lower(ie.email))) order by d.seq, m.id), '[]'::jsonb)
  from dpdp.icp_item i
  cross join lateral dpdp.icp_live_decision(i.id) d
  join dpdp.organisation o on o.id = i.org_id
  join dpdp.icp_item_answer a on a.item_id = i.id and a.holds
  join dpdp.membership m on m.id = a.membership_id and m.org_id = i.org_id and m.state = 'active' and m.said_not_me_at is null
  join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where i.status = 'active' and d.id is not null
    and not exists (select 1 from dpdp.email_send s where s.membership_id = m.id and s.kind = 'decision'
                    and s.period_key = 'decision:' || d.id and s.status <> 'failed')
$$;

-- The address is read here, never taken from the caller, and the caller cannot name a recipient who does not hold the line.
create or replace function public.dpdp_decision_email_record_dry_run(p_decision_id text, p_membership_id text, p_subject text, p_body_text text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_d dpdp.icp_decision;
  v_m dpdp.membership;
  v_email text;
begin
  select d.* into v_d from dpdp.icp_decision d where d.id = p_decision_id;
  if v_d.id is null or (dpdp.icp_live_decision(v_d.item_id)).id is distinct from v_d.id then
    return jsonb_build_object('recorded', false, 'reason', 'not_current');
  end if;
  select m.* into v_m from dpdp.membership m
  where m.id = p_membership_id and m.org_id = v_d.org_id and m.state = 'active' and m.said_not_me_at is null
    and exists (select 1 from dpdp.icp_item_answer a where a.item_id = v_d.item_id and a.membership_id = m.id and a.holds);
  if v_m.id is null then
    return jsonb_build_object('recorded', false, 'reason', 'not_recipient');
  end if;
  select ie.email into v_email from dpdp.identity_email ie where ie.identity_id = v_m.identity_id and ie.is_primary;
  if v_email is null or not exists (select 1 from dpdp.mail_allowlist al where al.email_lower = lower(v_email)) then
    return jsonb_build_object('recorded', false, 'reason', 'not_allowlisted');
  end if;
  begin
    insert into dpdp.email_send (org_id, membership_id, identity_id, kind, period_key, to_email, subject, body_text, status)
    values (v_m.org_id, v_m.id, v_m.identity_id, 'decision', 'decision:' || v_d.id, v_email, p_subject, p_body_text, 'dry_run');
  exception when unique_violation then
    return jsonb_build_object('recorded', false, 'reason', 'duplicate');
  end;
  perform public.dpdp__append_event(v_m.org_id, null, 'Automatic helper', 'decision_email_recorded',
    'Recorded a decision e-mail (dry run), membership ' || v_m.id);
  return jsonb_build_object('recorded', true, 'reason', 'dry_run');
end
$$;

revoke all on function public.dpdp_decision_email_due() from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_decision_email_record_dry_run(text, text, text, text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_decision_email_due() to service_role;
grant execute on function public.dpdp_decision_email_record_dry_run(text, text, text, text) to service_role;

commit;
