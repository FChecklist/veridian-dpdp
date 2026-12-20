-- Migration 0764 (P07 DPDP, security fix). Project P07 DPDP, app version 0.3.0.
-- Proposed change ID: CHG-P07-20261220-001. Status: NOT APPLIED. The owner applies it
-- to the live database only after approving the PR. Nothing in this file runs
-- on its own.
--
-- What changes (and why):
--  1. An invite code no longer grants access by itself. dpdp_join_org_via_invite
--     now creates a PENDING membership (dpdp.membership.state = 'pending').
--     dpdp__caller_membership only returns state = 'active' rows, so a pending
--     person cannot read the organisation's data until an owner approves them.
--  2. Invite codes expire after 7 days (dpdp.org_invite.expires_at). Codes that
--     were issued before this migration have expires_at NULL and keep working,
--     but a join with them still only creates a pending request.
--  3. An owner can revoke the current code (dpdp_revoke_org_invite).
--  4. An owner e-mail typed when a firm creates a client organisation becomes a
--     PENDING owner. That person gets access only after signing in with that
--     e-mail and calling dpdp_accept_owner_invite. The firm stays the acting
--     party until then. can_sign is granted at acceptance, not at creation.
--
-- Rules followed: public schema only, SECURITY DEFINER, search_path = '',
-- caller resolved on the server, one dpdp event per write. Every function here
-- is either new, or a full create-or-replace of a body copied from the file
-- named in its comment. Re-running this file is safe (IF NOT EXISTS, CREATE OR
-- REPLACE, ON CONFLICT).
--
-- Bodies copied from: dpdp_my_org_invite_link, dpdp_join_org_via_invite and
-- dpdp_timer_ensure_link_codes from db/reference-migrations-from-compliance-
-- tracker/0657_dpdp_wo016_step2_invite_and_link_personalization.sql;
-- dpdp__create_client_org_core from .../0609_dpdp_wo011_step5_rpc.sql (renamed
-- by 0734, body unchanged there). dpdp_create_client_org (0755) is not changed.

-- ---------------------------------------------------------------------
-- 1. Expiry on invite codes. NULL = issued before this migration (legacy).
-- ---------------------------------------------------------------------
alter table dpdp.org_invite add column if not exists expires_at timestamp;

-- ---------------------------------------------------------------------
-- 2. Issue or return this organisation's join code.
--    A live code (legacy, or not yet expired) is returned unchanged. An
--    expired or revoked code is replaced by a new one that lasts 7 days.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_my_org_invite_link(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_code text;
  v_expires timestamp;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_try int := 0;
  v_i int;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;

  select oi.code, oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  if v_code is not null and (v_expires is null or v_expires > v_now) then
    return jsonb_build_object('code', v_code, 'expiresAt', v_expires);
  end if;

  loop
    v_try := v_try + 1;
    v_code := '';
    for v_i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from dpdp.org_invite oi where oi.code = v_code);
    if v_try >= 10 then
      raise exception 'Could not generate an invite link, try again' using errcode = 'P0001';
    end if;
  end loop;

  insert into dpdp.org_invite (org_id, code, expires_at) values (v_m.org_id, v_code, v_now + interval '7 days')
  on conflict (org_id) do update set code = excluded.code, expires_at = excluded.expires_at;

  select oi.code, oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  return jsonb_build_object('code', v_code, 'expiresAt', v_expires);
end
$$;

revoke all on function public.dpdp_my_org_invite_link(text) from public, anon;
grant execute on function public.dpdp_my_org_invite_link(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 3. Redeem a code. Creates a PENDING staff membership (or re-opens a
--    revoked one as pending). Nobody gets access until an owner approves.
--    An active member is confirmed as before. A pending one gets pending.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_join_org_via_invite(p_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_identity text;
  v_org_id text;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_expires timestamp;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_m dpdp.membership;
begin
  if v_email = '' then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if v_code = '' then
    raise exception 'An invite link is required' using errcode = '22023';
  end if;

  select oi.org_id, oi.expires_at into v_org_id, v_expires from dpdp.org_invite oi where upper(oi.code) = v_code;
  if v_org_id is null or (v_expires is not null and v_expires <= v_now) then
    raise exception 'That invite link is not valid or has expired' using errcode = '22023';
  end if;

  v_identity := public.dpdp__find_or_create_identity(v_email);

  select m.* into v_m from dpdp.membership m
  where m.identity_id = v_identity and m.org_id = v_org_id
  order by m.created_at desc limit 1;

  if v_m.id is not null and v_m.state = 'active' then
    return jsonb_build_object('ok', true, 'orgId', v_org_id, 'membershipId', v_m.id, 'alreadyMember', true, 'pending', false);
  end if;
  if v_m.id is not null and v_m.state = 'pending' then
    return jsonb_build_object('ok', true, 'orgId', v_org_id, 'membershipId', v_m.id, 'alreadyMember', false, 'pending', true);
  end if;

  if v_m.id is not null then
    -- A revoked row exists (the unique key allows one row per person and
    -- organisation): ask again, as pending. Its level is kept as it was.
    update dpdp.membership set state = 'pending' where id = v_m.id;
  else
    v_m.id := replace(gen_random_uuid()::text, '-', '');
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state)
    values (v_m.id, v_identity, v_org_id, 'staff', 'invited', 'pending');
  end if;

  perform public.dpdp__append_event(v_org_id, v_identity, v_email, 'membership_requested',
    v_email || ' asked to join via an invite link (waiting for an owner to approve)', 'invited');

  return jsonb_build_object('ok', true, 'orgId', v_org_id, 'membershipId', v_m.id, 'alreadyMember', false, 'pending', true);
end
$$;

revoke all on function public.dpdp_join_org_via_invite(text) from public, anon;
grant execute on function public.dpdp_join_org_via_invite(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 4. Owner-only: list the join requests waiting for approval (staff only).
--    Pending OWNER invitations are not listed here; only the invitee can
--    accept those (section 8).
-- ---------------------------------------------------------------------
create or replace function public.dpdp_list_pending_members(p_org_id text default null)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_out jsonb;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can see join requests' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'membershipId', m.id,
      'email', i.primary_email,
      'requestedAt', m.created_at
    ) order by m.created_at), '[]'::jsonb)
  into v_out
  from dpdp.membership m
  join dpdp.identity i on i.id = m.identity_id
  where m.org_id = v_m.org_id and m.state = 'pending' and m.level = 'staff';
  return v_out;
end
$$;

revoke all on function public.dpdp_list_pending_members(text) from public, anon;
grant execute on function public.dpdp_list_pending_members(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 5. Owner-only: approve or decline a pending join request. Only staff
--    requests can be decided here. Pending owners must accept themselves.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_approve_member(p_org_id text, p_membership_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_t dpdp.membership;
  v_target_email text;
  v_owner_email text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can approve members' using errcode = '42501';
  end if;
  select t.* into v_t from dpdp.membership t
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.state = 'pending' and t.level = 'staff';
  if v_t.id is null then
    raise exception 'No pending join request with that id in this organisation' using errcode = '22023';
  end if;

  update dpdp.membership set state = 'active' where id = v_t.id;

  select i.primary_email into v_target_email from dpdp.identity i where i.id = v_t.identity_id;
  select i.primary_email into v_owner_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, v_owner_email, 'membership_approved',
    'Owner approved ' || v_target_email || ' to join', 'approved');

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'membershipId', v_t.id);
end
$$;

create or replace function public.dpdp_decline_member(p_org_id text, p_membership_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_t dpdp.membership;
  v_target_email text;
  v_owner_email text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can decline members' using errcode = '42501';
  end if;
  select t.* into v_t from dpdp.membership t
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.state = 'pending' and t.level = 'staff';
  if v_t.id is null then
    raise exception 'No pending join request with that id in this organisation' using errcode = '22023';
  end if;

  update dpdp.membership set state = 'revoked' where id = v_t.id;

  select i.primary_email into v_target_email from dpdp.identity i where i.id = v_t.identity_id;
  select i.primary_email into v_owner_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, v_owner_email, 'membership_declined',
    'Owner declined ' || v_target_email || ' joining', 'declined');

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'membershipId', v_t.id);
end
$$;

revoke all on function public.dpdp_approve_member(text, text) from public, anon;
grant execute on function public.dpdp_approve_member(text, text) to authenticated, app_runtime;
revoke all on function public.dpdp_decline_member(text, text) from public, anon;
grant execute on function public.dpdp_decline_member(text, text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 6. Owner-only: revoke the current join code. It stops working at once.
--    The next dpdp_my_org_invite_link call issues a new code.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_revoke_org_invite(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_owner_email text;
  v_n int;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can revoke the invite link' using errcode = '42501';
  end if;

  update dpdp.org_invite set expires_at = (clock_timestamp() at time zone 'UTC')
  where org_id = v_m.org_id and (expires_at is null or expires_at > (clock_timestamp() at time zone 'UTC'));
  get diagnostics v_n = row_count;

  if v_n > 0 then
    select i.primary_email into v_owner_email from dpdp.identity i where i.id = v_m.identity_id;
    perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, v_owner_email, 'invite_revoked',
      'Owner revoked the invite link', 'revoked');
  end if;

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'revoked', v_n > 0);
end
$$;

revoke all on function public.dpdp_revoke_org_invite(text) from public, anon;
grant execute on function public.dpdp_revoke_org_invite(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 7. Client creation: the owner e-mail becomes a PENDING owner (no access,
--    no can_sign). Body copied from 0609. Changed: the owner row (state
--    'pending', no can_sign) and the owner event text. Nothing else.
-- ---------------------------------------------------------------------
create or replace function public.dpdp__create_client_org_core(p_name text, p_product text, p_owner_email text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_name text := trim(coalesce(p_name, ''));
  v_owner text := lower(trim(coalesce(p_owner_email, '')));
  v_base text;
  v_slug text;
  v_n int := 1;
  v_org_id text;
  v_ca_membership_id text;
  v_owner_identity text;
  v_owner_membership_id text;
  v_jobs int;
begin
  v_identity := public.dpdp__caller_identity_id();
  if v_identity is null or not exists (select 1 from dpdp.membership m where m.identity_id = v_identity and m.state = 'active') then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'An organisation name is required' using errcode = '22023';
  end if;
  if p_product is null or p_product not in ('firm', 'institution') then
    raise exception 'product must be ''firm'' or ''institution''' using errcode = '22023';
  end if;
  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then
    v_base := 'org';
  end if;
  v_slug := v_base;
  while exists (select 1 from dpdp.organisation o where o.slug = v_slug) loop
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  end loop;

  v_org_id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.organisation (id, name, slug, product) values (v_org_id, v_name, v_slug, p_product);

  v_ca_membership_id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.membership (id, identity_id, org_id, level, joined_via)
  values (v_ca_membership_id, v_identity, v_org_id, 'staff', 'created');
  update dpdp.organisation set set_up_by_membership_id = v_ca_membership_id where id = v_org_id;

  perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'organisation_created', 'Organisation "' || v_name || '" created');
  v_jobs := public.dpdp__instantiate_obligations(v_org_id, v_identity);

  update dpdp.obligation o
  set assigned_person_id = v_identity
  from dpdp.obligation_template t
  where t.id = o.template_id and o.org_id = v_org_id and t.role_tag = 'CAPARTNER';
  perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'membership_named_in_role', 'Named ' || v_label || ' as CA partner');

  if v_owner <> '' then
    v_owner_identity := public.dpdp__find_or_create_identity(v_owner);
    v_owner_membership_id := replace(gen_random_uuid()::text, '-', '');
    -- PENDING until this person signs in and accepts (dpdp_accept_owner_invite).
    -- No can_sign here: it is granted at acceptance.
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state)
    values (v_owner_membership_id, v_owner_identity, v_org_id, 'owner', 'invited', 'pending');
    perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'membership_named_in_role', 'Invited ' || v_owner || ' as owner (no access until they accept)');
  end if;

  return jsonb_build_object('ok', true, 'orgId', v_org_id, 'slug', v_slug, 'jobs', v_jobs, 'ownerMembershipId', v_owner_membership_id);
end
$$;

revoke all on function public.dpdp__create_client_org_core(text, text, text) from public, anon, authenticated;
grant execute on function public.dpdp__create_client_org_core(text, text, text) to app_runtime;

-- ---------------------------------------------------------------------
-- 8. The invitee's own view and accept step. Both use the caller's
--    signed-in e-mail through dpdp__caller_identity_id(); neither creates
--    an identity.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_my_pending_owner_invites()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_identity text := public.dpdp__caller_identity_id();
  v_out jsonb;
begin
  if v_identity is null then
    return '[]'::jsonb;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'orgId', o.id,
      'orgName', o.name,
      'membershipId', m.id
    ) order by o.name), '[]'::jsonb)
  into v_out
  from dpdp.membership m
  join dpdp.organisation o on o.id = m.org_id
  where m.identity_id = v_identity and m.level = 'owner' and m.state = 'pending';
  return v_out;
end
$$;

create or replace function public.dpdp_accept_owner_invite(p_org_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text := public.dpdp__caller_identity_id();
  v_id text;
  v_email text;
begin
  if v_identity is null then
    raise exception 'Sign in with the e-mail address you were invited on' using errcode = '42501';
  end if;

  update dpdp.membership set state = 'active', can_sign = true
  where identity_id = v_identity and org_id = p_org_id and level = 'owner' and state = 'pending'
  returning id into v_id;
  if v_id is null then
    raise exception 'There is no owner invitation for you in that organisation' using errcode = '42501';
  end if;

  select i.primary_email into v_email from dpdp.identity i where i.id = v_identity;
  perform public.dpdp__append_event(p_org_id, v_identity, v_email, 'owner_invite_accepted',
    v_email || ' accepted the owner invitation', 'accepted');

  return jsonb_build_object('ok', true, 'orgId', p_org_id, 'membershipId', v_id);
end
$$;

revoke all on function public.dpdp_my_pending_owner_invites() from public, anon;
grant execute on function public.dpdp_my_pending_owner_invites() to authenticated, app_runtime;
revoke all on function public.dpdp_accept_owner_invite(text) from public, anon;
grant execute on function public.dpdp_accept_owner_invite(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 9. Monday-digest helper (service_role only). Body copied from 0657. The
--    only change: a code past its expiry is replaced before the digest is
--    built. The caller runs this before the digest (index.ts:348); if the
--    call fails, the e-mail goes out with the old code (index.ts:346-350).
--    Legacy codes (expires_at NULL) are left alone.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_timer_ensure_link_codes(p_org_id text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_try int;
  v_i int;
  v_identity text;
begin
  for v_identity in
    select distinct m.identity_id
    from dpdp.membership m
    where m.org_id = p_org_id and m.state = 'active'
      and not exists (select 1 from dpdp.referral r where r.identity_id = m.identity_id)
  loop
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_code := '';
      for v_i in 1..8 loop
        v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
      end loop;
      exit when not exists (select 1 from dpdp.referral r where r.code = v_code);
      exit when v_try >= 10; -- best-effort: this identity gets no code this run, tried again next Monday
    end loop;
    if v_try < 10 then
      insert into dpdp.referral (identity_id, code, consented_at, state)
      values (v_identity, v_code, (clock_timestamp() at time zone 'UTC'), 'active')
      on conflict (identity_id) do nothing;
    end if;
  end loop;

  -- No live invite code (none yet, or expired or revoked): issue one that lasts 7 days.
  if not exists (select 1 from dpdp.org_invite oi where oi.org_id = p_org_id
      and (oi.expires_at is null or oi.expires_at > (clock_timestamp() at time zone 'UTC'))) then
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_code := '';
      for v_i in 1..8 loop
        v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
      end loop;
      exit when not exists (select 1 from dpdp.org_invite oi where oi.code = v_code);
      exit when v_try >= 10;
    end loop;
    if v_try < 10 then
      insert into dpdp.org_invite (org_id, code, expires_at)
      values (p_org_id, v_code, (clock_timestamp() at time zone 'UTC') + interval '7 days')
      on conflict (org_id) do update set code = excluded.code, expires_at = excluded.expires_at;
    end if;
  end if;
end
$$;

revoke all on function public.dpdp_timer_ensure_link_codes(text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_timer_ensure_link_codes(text) to service_role;
