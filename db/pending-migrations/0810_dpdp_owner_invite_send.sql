-- Migration 0810 (DPDP, DP-03). Apply AFTER 0772. Status: NOT APPLIED. The owner applies it after approving the PR.
--
-- What it does: the database side of really sending the owner invitation once.
--   claim  -> takes a queued invitation before it is sent (15 minute hold), returns the address and an idempotency key
--   mark   -> 'sent' or 'failed'
--   resend -> the firm or an owner asks for it again (at most once in 10 minutes)
--   a 10-minute schedule that posts job "owner_invite", copied from the existing billing schedule when there is one.
-- No e-mail goes out until the Edge Function has DPDP_OWNER_INVITE_SEND=on.
--
-- Rollback: db/pending-migrations/down/0810_dpdp_owner_invite_send.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.membership add column if not exists invite_attempt integer not null default 0;
alter table dpdp.membership add column if not exists invite_claimed_at timestamp;

create or replace function public.dpdp_owner_invite_claim(p_membership_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_m dpdp.membership;
  v_email text;
begin
  update dpdp.membership set invite_claimed_at = v_now
  where id = p_membership_id and level = 'owner' and state = 'pending' and invite_state = 'queued'
    and created_at > v_now - interval '14 days'
    and (invite_claimed_at is null or invite_claimed_at < v_now - interval '15 minutes')
  returning * into v_m;
  if v_m.id is null then
    return jsonb_build_object('claimed', false);
  end if;
  select ie.email into v_email from dpdp.identity_email ie where ie.identity_id = v_m.identity_id and ie.is_primary;
  return jsonb_build_object('claimed', v_email is not null, 'email', v_email,
    'idempotencyKey', 'dpdp-owner-invite/' || v_m.id || '/' || to_char(v_m.created_at, 'YYYYMMDDHH24MISSUS') || '/' || v_m.invite_attempt);
end
$$;

create or replace function public.dpdp_owner_invite_mark(p_membership_id text, p_status text)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_status not in ('sent', 'failed') then
    raise exception 'status must be sent or failed' using errcode = '22023';
  end if;
  update dpdp.membership set invite_state = p_status
  where id = p_membership_id and level = 'owner' and state = 'pending' and invite_state = 'queued';
end
$$;

create or replace function public.dpdp_resend_owner_invite(p_org_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_m dpdp.membership;
  v_t dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can invite an owner' using errcode = '42501';
  end if;
  select t.* into v_t from dpdp.membership t
  where t.org_id = v_m.org_id and t.level = 'owner' and t.state = 'pending'
    and t.created_at > v_now - interval '14 days'
  order by t.created_at desc, t.id limit 1
  for update;
  if v_t.id is null then
    raise exception 'No pending owner invitation in this organisation' using errcode = '22023';
  end if;
  if v_t.invite_state not in ('sent', 'delivered', 'failed')
     or coalesce(v_t.invite_claimed_at > v_now - interval '10 minutes', false) then
    raise exception 'The invitation was sent a short while ago. Please wait 10 minutes.' using errcode = '22023';
  end if;
  update dpdp.membership set invite_state = 'queued', invite_attempt = invite_attempt + 1, invite_claimed_at = null
  where id = v_t.id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'A member', 'owner_invite_queued',
    'Owner invitation queued again, membership ' || v_t.id, 'queued');
  return jsonb_build_object('ok', true);
end
$$;

revoke all on function public.dpdp_owner_invite_claim(text) from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_owner_invite_mark(text, text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_owner_invite_claim(text) to service_role;
grant execute on function public.dpdp_owner_invite_mark(text, text) to service_role;
revoke all on function public.dpdp_resend_owner_invite(text) from public, anon;
grant execute on function public.dpdp_resend_owner_invite(text) to authenticated, app_runtime;

do $$
declare
  v_command text;
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    execute 'select command from cron.job where jobname = ''dpdp-billing-due''' into v_command;
    if v_command like '%billing_due%' then
      execute format('select cron.schedule(%L, %L, %L)', 'dpdp-owner-invite', '*/10 * * * *', replace(v_command, 'billing_due', 'owner_invite'));
    else
      raise notice 'dpdp-billing-due schedule not found: schedule job owner_invite by hand';
    end if;
  end if;
end
$$;

commit;
