-- Migration 0772 (DPDP, plan steps DPDP-025 and DPDP-026). Apply AFTER 0771.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- What it does:
--   1. dpdp.membership gets invite_state (created, queued, sent, delivered, failed) for a pending owner.
--   2. public.dpdp_queue_owner_invite sets it to queued and writes one History row (no e-mail address).
--   3. public.dpdp_my_clients (0612) returns one new key, ownerInviteState.
--   4. Two service_role functions let dpdp-lifecycle-email record a DRY RUN of the invite e-mail, only for
--      addresses on dpdp.mail_allowlist. Nothing here or there sends an e-mail: 'sent' and 'delivered' are
--      reserved for a later real sender.
--
-- Rollback: db/pending-migrations/down/0772_dpdp_owner_invite_state.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.membership add column if not exists invite_state text;
alter table dpdp.membership drop constraint if exists membership_invite_state_check;
alter table dpdp.membership add constraint membership_invite_state_check
  check (invite_state in ('created', 'queued', 'sent', 'delivered', 'failed'));

-- A trigger, so every existing path that makes a pending owner (0764) starts at 'created' without rewriting it.
create or replace function dpdp.owner_invite_state_start()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.level = 'owner' and new.state = 'pending' then
    if tg_op = 'INSERT' then
      new.invite_state := 'created';
    elsif old.state is distinct from new.state or old.level is distinct from new.level or old.created_at is distinct from new.created_at then
      new.invite_state := 'created';  -- a re-opened invitation starts again
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists owner_invite_state_start on dpdp.membership;
create trigger owner_invite_state_start before insert or update on dpdp.membership
  for each row execute function dpdp.owner_invite_state_start();

-- Who may queue: an active owner of the organisation, or the member who set it up (the accountant).
create or replace function public.dpdp_queue_owner_invite(p_org_id text, p_membership_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_t dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can invite an owner' using errcode = '42501';
  end if;
  select t.* into v_t from dpdp.membership t
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.level = 'owner' and t.state = 'pending'
    and t.created_at > (clock_timestamp() at time zone 'UTC') - interval '14 days'
  for update;
  if v_t.id is null then
    raise exception 'No pending owner invitation with that id in this organisation' using errcode = '22023';
  end if;

  if coalesce(v_t.invite_state, 'created') not in ('created', 'failed') then
    return jsonb_build_object('ok', true, 'inviteState', v_t.invite_state, 'changed', false);
  end if;
  update dpdp.membership set invite_state = 'queued' where id = v_t.id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'A member', 'owner_invite_queued',
    'Owner invitation queued, membership ' || v_t.id, 'queued');
  return jsonb_build_object('ok', true, 'inviteState', 'queued', 'changed', true);
end
$$;
revoke all on function public.dpdp_queue_owner_invite(text, text) from public, anon;
grant execute on function public.dpdp_queue_owner_invite(text, text) to authenticated, app_runtime;

alter table dpdp.email_send drop constraint if exists email_send_kind_check;
alter table dpdp.email_send add constraint email_send_kind_check
  check (kind in ('monday_digest', 'escalation', 'leak_clock', 'rights_clock', 'statutory', 'invoice', 'owner_invite'));

-- Queued, unexpired invitations. 'firmName' is the accountant's own organisation, else the organisation itself.
create or replace function public.dpdp_owner_invite_due()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'membershipId', m.id,
      'orgName', o.name,
      'firmName', coalesce((
        select fo.name from dpdp.membership s
        join dpdp.membership f on f.identity_id = s.identity_id and f.state = 'active' and f.level = 'owner'
        join dpdp.organisation fo on fo.id = f.org_id and fo.set_up_by_membership_id is null
        where s.id = o.set_up_by_membership_id
        order by f.created_at, f.id limit 1), o.name),
      'toEmail', ie.email,
      'allowlisted', exists (select 1 from dpdp.mail_allowlist a where a.email_lower = lower(ie.email))
    ) order by m.created_at, m.id), '[]'::jsonb)
  from dpdp.membership m
  join dpdp.organisation o on o.id = m.org_id
  join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where m.level = 'owner' and m.state = 'pending' and m.invite_state = 'queued'
    and m.created_at > (clock_timestamp() at time zone 'UTC') - interval '14 days'
$$;

-- Records what WOULD be sent. The address is read here, never taken from the caller. One row per invitation.
create or replace function public.dpdp_owner_invite_record_dry_run(p_membership_id text, p_subject text, p_body_text text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
begin
  select m.* into v_m from dpdp.membership m
  where m.id = p_membership_id and m.level = 'owner' and m.state = 'pending' and m.invite_state = 'queued'
    and m.created_at > (clock_timestamp() at time zone 'UTC') - interval '14 days'
  for update;
  if v_m.id is null then
    return jsonb_build_object('recorded', false, 'reason', 'not_queued');
  end if;
  select ie.email into v_email from dpdp.identity_email ie where ie.identity_id = v_m.identity_id and ie.is_primary;
  if v_email is null or not exists (select 1 from dpdp.mail_allowlist a where a.email_lower = lower(v_email)) then
    return jsonb_build_object('recorded', false, 'reason', 'not_allowlisted');
  end if;
  begin
    insert into dpdp.email_send (org_id, membership_id, identity_id, kind, period_key, to_email, subject, body_text, status)
    values (v_m.org_id, v_m.id, v_m.identity_id, 'owner_invite', 'invite:' || to_char(v_m.created_at, 'YYYYMMDDHH24MISSUS'),
      v_email, p_subject, p_body_text, 'dry_run');
  exception when unique_violation then
    return jsonb_build_object('recorded', false, 'reason', 'duplicate');
  end;
  return jsonb_build_object('recorded', true, 'reason', 'dry_run');
end
$$;

revoke all on function public.dpdp_owner_invite_due() from public, anon, authenticated, app_runtime;
revoke all on function public.dpdp_owner_invite_record_dry_run(text, text, text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_owner_invite_due() to service_role;
grant execute on function public.dpdp_owner_invite_record_dry_run(text, text, text) to service_role;

create or replace function public.dpdp_my_clients()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_out jsonb;
begin
  v_identity := public.dpdp__caller_identity_id();
  if v_identity is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'org', jsonb_build_object('id', c.org_id, 'name', c.name, 'product', coalesce(c.product, 'firm')),
      'caSub', c.ca_sub,
      'done', c.done,
      'total', c.total,
      'whereItIs', case
        when c.set_up_by is not null and c.owner_confirmed_at is null and not c.has_owner then 'No owner named yet'
        when c.set_up_by is not null and c.owner_confirmed_at is null then 'Waiting for the owner to confirm'
        when c.done = 0 then 'Not started'
        when c.total > 0 and c.done = c.total then 'Signed off'
        when c.open_other = 0 and c.open_mgr = 0 then 'Ready to sign'
        when c.open_other = 0 then 'With the CA manager'
        else 'In progress'
      end,
      'dataLocations', c.data_locations,
      'ownerConfirmedAt', c.owner_confirmed_at,
      'setUpByMe', coalesce(c.set_up_by = c.membership_id, false),
      -- 0772: the invite state of the newest owner who has not accepted yet; null when nobody is waiting.
      'ownerInviteState', (select coalesce(mi.invite_state, 'created') from dpdp.membership mi
        where mi.org_id = c.org_id and mi.level = 'owner' and mi.state = 'pending'
        order by mi.created_at desc, mi.id limit 1)
    ) order by c.created_at, c.org_id), '[]'::jsonb)
  into v_out
  from (
    select
      m.id as membership_id, m.org_id, m.created_at, o.name, o.product, o.set_up_by_membership_id as set_up_by, o.owner_confirmed_at,
      case when bool_or(t.role_tag = 'CAPARTNER' and ob.assigned_person_id = v_identity and ob.state <> 'not_applicable') then 'partner'
           when bool_or(t.role_tag = 'CAMGR' and ob.assigned_person_id = v_identity and ob.state <> 'not_applicable') then 'manager'
           -- finding 1: the CA who set the org up is its partner even when
           -- the product's library has no CA-tagged job (schools)
           when o.set_up_by_membership_id = m.id then 'partner' end as ca_sub,
      (count(*) filter (where ob.state in ('closed', 'submitted')))::int as done,
      (count(*) filter (where ob.state <> 'not_applicable'))::int as total,
      (count(*) filter (where ob.state not in ('closed', 'submitted', 'not_applicable') and t.role_tag = 'CAMGR'))::int as open_mgr,
      (count(*) filter (where ob.state not in ('closed', 'submitted', 'not_applicable') and coalesce(t.role_tag, '') not in ('CAMGR', 'CAPARTNER')))::int as open_other,
      (select count(*)::int from dpdp.data_location dl join dpdp.data_category dc on dc.id = dl.category_id where dc.org_id = m.org_id) as data_locations,
      -- finding 2: is there anybody who COULD confirm?
      exists (select 1 from dpdp.membership mo where mo.org_id = m.org_id and mo.level = 'owner' and mo.state = 'active') as has_owner
    from dpdp.membership m
    join dpdp.organisation o on o.id = m.org_id
    join dpdp.obligation ob on ob.org_id = m.org_id
    join dpdp.obligation_template t on t.id = ob.template_id
    where m.identity_id = v_identity and m.state = 'active'
    group by m.id, m.org_id, m.created_at, o.name, o.product, o.set_up_by_membership_id, o.owner_confirmed_at
  ) c
  where c.ca_sub is not null;
  return v_out;
end
$$;

revoke all on function public.dpdp_my_clients() from public, anon;
grant execute on function public.dpdp_my_clients() to authenticated;

commit;
