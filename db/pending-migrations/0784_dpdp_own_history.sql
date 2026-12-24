-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
-- Migration 0784 (plan steps DPDP-065, DPDP-066, DPDP-071). Apply AFTER 0783.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: (1) each person can read their OWN History rows, whatever their role. Filtered on the actor's identity, not the actor label:
-- the label is a role ("Owner", "Member") shared by several people. Read only. (2) the DRY RUN record of the weekly history e-mail,
-- one per person per ISO week, allowlisted addresses only.
--
-- Rollback: db/pending-migrations/down/0784_dpdp_own_history.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.email_send drop constraint if exists email_send_kind_check;
alter table dpdp.email_send add constraint email_send_kind_check
  check (kind in ('monday_digest', 'escalation', 'leak_clock', 'rights_clock', 'statutory', 'invoice', 'owner_invite', 'decision', 'weekly_history'));

create or replace function public.dpdp_my_history(p_org_id text, p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if public.dpdp__caller_identity_id() is null or v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'kind', e.kind, 'summary', e.summary, 'detail', e.detail,
        'actorLabel', e.actor_label, 'occurredAt', to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) order by e.occurred_at desc), '[]'::jsonb)
    from (select ev.* from dpdp.event ev where ev.org_id = v_m.org_id and ev.actor_identity_id = v_m.identity_id
          order by ev.occurred_at desc limit greatest(least(coalesce(p_limit, 50), 50), 1)) e);
end
$$;
revoke all on function public.dpdp_my_history(text, integer) from public, anon;
grant execute on function public.dpdp_my_history(text, integer) to authenticated, app_runtime;

-- People with at least one History row of their own, who have not stopped the weekly e-mail and have none for this week.
create or replace function public.dpdp_history_email_due(p_now timestamptz default now())
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('membershipId', m.id, 'orgName', o.name, 'toEmail', ie.email,
      'allowlisted', exists (select 1 from dpdp.mail_allowlist al where al.email_lower = lower(ie.email))) order by m.id), '[]'::jsonb)
  from dpdp.membership m
  join dpdp.organisation o on o.id = m.org_id
  join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  left join dpdp.email_preference ep on ep.membership_id = m.id
  where m.state = 'active' and m.said_not_me_at is null and ep.unsubscribed_at is null and not coalesce(ep.statutory_only, false)
    and exists (select 1 from dpdp.event e where e.org_id = m.org_id and e.actor_identity_id = m.identity_id)
    and not exists (select 1 from dpdp.email_send s where s.membership_id = m.id and s.kind = 'weekly_history'
                    and s.period_key = dpdp.monday_week_key(p_now) and s.status <> 'failed')
$$;

create or replace function public.dpdp_history_email_record_dry_run(p_membership_id text, p_subject text, p_body_text text, p_now timestamptz default now())
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_email text;
begin
  select m.* into v_m from dpdp.membership m where m.id = p_membership_id and m.state = 'active' and m.said_not_me_at is null;
  if v_m.id is null or exists (select 1 from dpdp.email_preference ep where ep.membership_id = v_m.id
                               and (ep.unsubscribed_at is not null or ep.statutory_only)) then
    return jsonb_build_object('recorded', false, 'reason', 'not_recipient');
  end if;
  select ie.email into v_email from dpdp.identity_email ie where ie.identity_id = v_m.identity_id and ie.is_primary;
  if v_email is null or not exists (select 1 from dpdp.mail_allowlist al where al.email_lower = lower(v_email)) then
    return jsonb_build_object('recorded', false, 'reason', 'not_allowlisted');
  end if;
  begin
    insert into dpdp.email_send (org_id, membership_id, identity_id, kind, period_key, to_email, subject, body_text, status)
    values (v_m.org_id, v_m.id, v_m.identity_id, 'weekly_history', dpdp.monday_week_key(p_now), v_email, p_subject, p_body_text, 'dry_run');
  exception when unique_violation then
    return jsonb_build_object('recorded', false, 'reason', 'duplicate');
  end;
  -- No actor identity: this row is not part of anybody's own history.
  perform public.dpdp__append_event(v_m.org_id, null, 'Automatic helper', 'history_email_recorded',
    'Recorded a weekly history e-mail (dry run), membership ' || v_m.id);
  return jsonb_build_object('recorded', true, 'reason', 'dry_run');
end
$$;

revoke all on function public.dpdp_history_email_due(timestamptz) from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_history_email_record_dry_run(text, text, text, timestamptz) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_history_email_due(timestamptz) to service_role;
grant execute on function public.dpdp_history_email_record_dry_run(text, text, text, timestamptz) to service_role;

commit;
