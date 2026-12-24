-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-002   Date: 2026-12-24
-- Migration 0780 (plan steps DPDP-054, DPDP-055, DPDP-056). Apply AFTER 0779.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: the e-mail link to the answer page (/act/#answer=<token>). Same pattern as the other e-mail buttons:
-- only the SHA-256 hash of the token is stored, it expires (7 days), it works once, and it is bound to one member.
-- It can only be issued for an e-mail send row of that same member. A signed-in person who is not that member is refused.
--
-- Rollback: db/pending-migrations/down/0780_dpdp_answer_link.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create table if not exists dpdp.icp_answer_token (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  token_hash text not null unique,
  membership_id text not null references dpdp.membership (id) on delete cascade,
  identity_id text not null,
  email_send_id text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table dpdp.icp_answer_token enable row level security;
revoke all on table dpdp.icp_answer_token from public, anon, authenticated, app_runtime;

create or replace function public.dpdp_timer_issue_answer_token(p_membership_id text, p_email_send_id text, p_ttl interval default interval '7 days')
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_raw text := dpdp.new_opaque_token();
begin
  select m.* into v_m from dpdp.membership m where m.id = p_membership_id and m.state = 'active';
  -- Wrong recipient: the send this link goes into must be this member's own.
  if v_m.id is null or not exists (select 1 from dpdp.email_send s where s.id = p_email_send_id and s.membership_id = v_m.id) then
    raise exception 'This link is not valid or has expired' using errcode = '42501';
  end if;
  insert into dpdp.icp_answer_token (token_hash, membership_id, identity_id, email_send_id, expires_at)
  values (dpdp.email_token_hash(v_raw), v_m.id, v_m.identity_id, p_email_send_id, now() + p_ttl);
  return v_raw;
end
$$;

-- The member a link may act for, or nothing. Refuses: unknown or expired link, a member who has left or said "not me",
-- and a signed-in person who is someone else.
create or replace function dpdp.answer_link_member(t dpdp.icp_answer_token)
returns dpdp.membership language sql stable security definer set search_path = '' as $$
  select m.* from dpdp.membership m
  where m.id = t.membership_id and m.identity_id = t.identity_id and m.state = 'active' and m.said_not_me_at is null
    and t.expires_at > now()
    and (nullif(auth.jwt() ->> 'email', '') is null or public.dpdp__caller_identity_id() is not distinct from t.identity_id)
$$;
revoke all on function dpdp.answer_link_member(dpdp.icp_answer_token) from public, anon, authenticated, app_runtime;

-- Zero writes: what the page shows before Submit.
create or replace function public.dpdp_preview_answer_link(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_t dpdp.icp_answer_token;
  v_m dpdp.membership;
begin
  select t.* into v_t from dpdp.icp_answer_token t where t.token_hash = dpdp.email_token_hash(p_token);
  if v_t.id is not null then v_m := dpdp.answer_link_member(v_t); end if;
  if v_m.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  if v_t.used_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'This link has already been used. Nothing has changed.');
  end if;
  return jsonb_build_object('ok', true,
    'orgName', (select o.name from dpdp.organisation o where o.id = v_m.org_id),
    'items', dpdp.answer_items(v_m.org_id, v_m.id));
end
$$;

create or replace function public.dpdp_apply_answer_link(p_token text, p_answers jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_t dpdp.icp_answer_token;
  v_m dpdp.membership;
  v_n integer;
begin
  select t.* into v_t from dpdp.icp_answer_token t where t.token_hash = dpdp.email_token_hash(p_token) for update;
  if v_t.id is not null then v_m := dpdp.answer_link_member(v_t); end if;
  if v_m.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  if v_t.used_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'This link has already been used. Nothing has changed.');
  end if;
  begin
    v_n := dpdp.save_item_answers(v_m, p_answers);
  exception when invalid_parameter_value then
    return jsonb_build_object('ok', false, 'reason', 'That is not an answer this link can record.');
  end;
  update dpdp.icp_answer_token set used_at = now() where id = v_t.id;
  return jsonb_build_object('ok', true, 'saved', v_n);
end
$$;

-- Who gets the Discover link this week: active members whose contact type falls in one of the chosen groups (0775),
-- who have not stopped the weekly e-mail, and who still have an unanswered line. Ids only.
create or replace function public.dpdp_timer_discover_recipients(p_org_id text, p_groups text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(m.id order by m.id), '[]'::jsonb)
  from dpdp.membership m
  left join dpdp.email_preference ep on ep.membership_id = m.id
  where m.org_id = p_org_id and m.state = 'active' and m.said_not_me_at is null
    and dpdp.contact_kind_group(m.contact_kind) = any(p_groups)
    and ep.unsubscribed_at is null and not coalesce(ep.statutory_only, false)
    and exists (select 1 from dpdp.icp_item i where i.org_id = m.org_id and i.status = 'active' and i.kind in ('data_set', 'system')
                and not exists (select 1 from dpdp.icp_item_answer a where a.item_id = i.id and a.membership_id = m.id))
$$;

revoke all on function public.dpdp_timer_issue_answer_token(text, text, interval) from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_timer_discover_recipients(text, text[]) from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_preview_answer_link(text) from public;
revoke all on function public.dpdp_apply_answer_link(text, jsonb) from public;
grant execute on function public.dpdp_timer_issue_answer_token(text, text, interval) to service_role;
grant execute on function public.dpdp_timer_discover_recipients(text, text[]) to service_role;
grant execute on function public.dpdp_preview_answer_link(text) to anon, authenticated, service_role, app_runtime;
grant execute on function public.dpdp_apply_answer_link(text, jsonb) to anon, authenticated, service_role, app_runtime;

commit;
