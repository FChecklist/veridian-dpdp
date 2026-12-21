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
--  2. New invite codes expire 7 days after they are issued (dpdp.org_invite.expires_at).
--     Codes that exist when this file is applied get an expiry 7 days after that
--     moment (section 1). A code already sent by e-mail stops working then.
--  3. Only an owner can issue, re-issue or revoke the code (dpdp_my_org_invite_link,
--     dpdp_revoke_org_invite). The weekly Monday digest carries the code only while it
--     is LIVE (section 11: not revoked, not expired), and the
--     renderer puts the invite line only in digests for ACTIVE OWNERS
--     (supabase/functions/dpdp-monday-email/render.ts). Staff digests have no code.
--     The Monday timer does not re-issue a code that an owner revoked (section 9).
--  4. An owner e-mail typed when a firm creates a client organisation becomes a
--     PENDING owner. That person gets access only after signing in with that
--     e-mail and calling dpdp_accept_owner_invite, within 14 days of the invitation.
--     The owner who invited them can withdraw the invitation (dpdp_withdraw_owner_invite).
--     The firm stays the acting party until then. can_sign is granted at acceptance.
--  5. An owner can invite a pending owner into an EXISTING organisation with
--     dpdp_invite_owner (section 8c). It sends no e-mail; the invitee finds it
--     through dpdp_my_pending_owner_invites after signing in.
--  6. A join is refused once 50 requests or live owner invitations are waiting in
--     one organisation. Owner invitations older than 14 days do not count. The
--     join and dpdp_invite_owner take a transaction lock per organisation, so the
--     count is taken one call at a time for that organisation.
--  7. A former owner's row is never re-opened by an invite code (section 3). An
--     owner's own invitation (section 8c) can re-open a revoked row as a pending owner.
--
-- Rules followed: public schema only, SECURITY DEFINER, search_path = '',
-- caller resolved on the server. Writes append dpdp events;
-- dpdp__create_client_org_core appends three directly. Every function here is either new,
-- or a full create-or-replace of a body copied from the file named in its comment,
-- with the changes listed in that comment. Re-running this file is safe (IF NOT
-- EXISTS, CREATE OR REPLACE, ON CONFLICT, and the backfill touches only NULL expiries).
--
-- Bodies copied from: dpdp_my_org_invite_link, dpdp_join_org_via_invite and
-- dpdp_timer_ensure_link_codes from db/reference-migrations-from-compliance-tracker/0657_dpdp_wo016_step2_invite_and_link_personalization.sql;
-- dpdp__create_client_org_core from .../0609_dpdp_wo011_step5_rpc.sql (renamed
-- by 0734, body unchanged there); dpdp_timer_invoice_details from .../0660_dpdp_invoice_email_kind.sql.
-- dpdp_create_client_org (0755) is not changed.

-- ---------------------------------------------------------------------
-- 1. Expiry and revoke time on invite codes. Existing codes (expires_at NULL)
--    get an expiry 7 days after this file is applied. Re-running changes nothing,
--    because the update only touches rows whose expiry is still NULL.
--    revoked_at is set when an owner revokes the code; it stays NULL otherwise.
-- ---------------------------------------------------------------------
alter table dpdp.org_invite add column if not exists expires_at timestamp;
alter table dpdp.org_invite add column if not exists revoked_at timestamp;
update dpdp.org_invite set expires_at = (clock_timestamp() at time zone 'UTC') + interval '7 days'
where expires_at is null;

-- ---------------------------------------------------------------------
-- 2. Issue or return this organisation's join code. Owner only.
--    A live code is returned unchanged. An expired or revoked code is replaced
--    by a new one that lasts 7 days. Changes from 0657: owner check, expiry,
--    revoked_at cleared on re-issue, the upsert only replaces an expired row,
--    and random bytes from pgcrypto (extensions.gen_random_bytes) instead of random().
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
  -- Only an owner can issue the code, so a staff member cannot re-issue one after a revoke.
  if v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can see or issue the invite link' using errcode = '42501';
  end if;

  select oi.code, oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  if v_code is not null and (v_expires is null or v_expires > v_now) then
    return jsonb_build_object('code', v_code, 'expiresAt', v_expires);
  end if;

  loop
    v_try := v_try + 1;
    v_code := '';
    -- Each character uses one random byte. 256 is a multiple of the 32-character
    -- alphabet, so every character is equally likely.
    for v_i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1);
    end loop;
    exit when not exists (select 1 from dpdp.org_invite oi where oi.code = v_code);
    if v_try >= 10 then
      raise exception 'Could not generate an invite link, try again' using errcode = 'P0001';
    end if;
  end loop;

  -- ON CONFLICT: a live code written by a concurrent call is kept, not overwritten.
  insert into dpdp.org_invite as oi (org_id, code, expires_at) values (v_m.org_id, v_code, v_now + interval '7 days')
  on conflict (org_id) do update set code = excluded.code, expires_at = excluded.expires_at, revoked_at = null
  where oi.expires_at is null or oi.expires_at <= v_now;

  select oi.code, oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  return jsonb_build_object('code', v_code, 'expiresAt', v_expires);
end
$$;

revoke all on function public.dpdp_my_org_invite_link(text) from public, anon;
grant execute on function public.dpdp_my_org_invite_link(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 3. Redeem a code. Creates a PENDING staff membership (or re-opens a
--    revoked staff one as pending). Nobody gets access until an owner approves.
--    An active member is confirmed as before. A pending one gets pending.
--    A revoked OWNER row is refused: an invite code never brings an owner back.
--    At most 50 requests or live owner invitations may wait in one organisation.
--    The count is taken under a transaction lock for that organisation.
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
  v_waiting int;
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

  -- A revoked OWNER row is never re-opened by a code. Otherwise a removed owner could
  -- rejoin with any member's code and then accept as an owner with can_sign.
  -- An owner can invite them again with dpdp_invite_owner (section 8c).
  if v_m.id is not null and v_m.level = 'owner' then
    raise exception 'Owner access cannot be requested with an invite link. Ask an owner to send you an owner invitation to your e-mail address' using errcode = '42501';
  end if;

  -- Serialise the count per organisation. Owner invitations older than 14 days do not count.
  perform pg_advisory_xact_lock(hashtext('dpdp-cap:' || v_org_id));
  select count(*) into v_waiting from dpdp.membership m
  where m.org_id = v_org_id and m.state = 'pending'
    and not (m.level = 'owner' and m.created_at <= v_now - interval '14 days');
  if v_waiting >= 50 then
    raise exception 'This organisation already has 50 requests or invitations waiting. An owner must decide some of them first' using errcode = '53400';
  end if;

  if v_m.id is not null then
    -- A revoked staff row (the unique key allows one row per person and
    -- organisation): ask again, as pending, with a new request time.
    update dpdp.membership set state = 'pending', created_at = v_now, revoked_at = null where id = v_m.id;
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
-- 4. Owner-only: list the requests and invitations still waiting. Each row
--    has a level. Staff rows can be approved or declined (section 5). Owner
--    rows can only be accepted by the invitee (section 8) or withdrawn by an
--    owner (section 8b). An owner invitation has expiresAt 14 days after it was sent.
--    Expired owner invitations are still listed (with a past expiresAt); they
--    have no flag of their own yet.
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
      'requestedAt', m.created_at,
      'level', m.level,
      'expiresAt', case when m.level = 'owner' then m.created_at + interval '14 days' end
    ) order by m.created_at), '[]'::jsonb)
  into v_out
  from dpdp.membership m
  join dpdp.identity i on i.id = m.identity_id
  where m.org_id = v_m.org_id and m.state = 'pending';
  return v_out;
end
$$;

revoke all on function public.dpdp_list_pending_members(text) from public, anon;
grant execute on function public.dpdp_list_pending_members(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 5. Owner-only: approve or decline a pending join request. Only staff
--    requests can be decided here. Pending owners are handled in section 8.
--    Decline sets revoked_at, as erasure does (0752). The row is locked
--    (for update) before the state check, so a decision made at the same time
--    as another one cannot flip the state twice.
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
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.state = 'pending' and t.level = 'staff'
  for update;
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
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.state = 'pending' and t.level = 'staff'
  for update;
  if v_t.id is null then
    raise exception 'No pending join request with that id in this organisation' using errcode = '22023';
  end if;

  update dpdp.membership set state = 'revoked', revoked_at = (clock_timestamp() at time zone 'UTC') where id = v_t.id;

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
-- 6. Owner-only: revoke the current join code. It stops working at once
--    (expires_at = now) and revoked_at is set, so the Monday timer does not
--    issue a replacement (section 9). An owner issues a new code with
--    dpdp_my_org_invite_link.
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

  update dpdp.org_invite set expires_at = (clock_timestamp() at time zone 'UTC'), revoked_at = (clock_timestamp() at time zone 'UTC')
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
--    signed-in e-mail through dpdp__caller_identity_id() (case-insensitive);
--    neither creates an identity. An invitation older than 14 days is no
--    longer shown or accepted.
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
  where m.identity_id = v_identity and m.level = 'owner' and m.state = 'pending'
    and m.created_at > (clock_timestamp() at time zone 'UTC') - interval '14 days';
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
    and created_at > (clock_timestamp() at time zone 'UTC') - interval '14 days'
  returning id into v_id;
  if v_id is null then
    raise exception 'There is no current owner invitation for you in that organisation' using errcode = '42501';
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
-- 8b. Owner-only: withdraw a pending owner invitation (for example one sent
--     to a mistyped address). Only the owner of that organisation can do it.
--     No e-mail is sent to the invitee; the invitation is simply no longer
--     accepted. The row is kept (state 'revoked', revoked_at set), not deleted.
--     The row is locked (for update) before the state check.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_withdraw_owner_invite(p_org_id text, p_membership_id text)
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
    raise exception 'Only an owner of this organisation can withdraw an owner invitation' using errcode = '42501';
  end if;
  select t.* into v_t from dpdp.membership t
  where t.id = p_membership_id and t.org_id = v_m.org_id and t.state = 'pending' and t.level = 'owner'
  for update;
  if v_t.id is null then
    raise exception 'No pending owner invitation with that id in this organisation' using errcode = '22023';
  end if;

  update dpdp.membership set state = 'revoked', revoked_at = (clock_timestamp() at time zone 'UTC') where id = v_t.id;

  select i.primary_email into v_target_email from dpdp.identity i where i.id = v_t.identity_id;
  select i.primary_email into v_owner_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, v_owner_email, 'owner_invite_withdrawn',
    'Owner withdrew the owner invitation sent to ' || v_target_email, 'withdrawn');

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'membershipId', v_t.id);
end
$$;

revoke all on function public.dpdp_withdraw_owner_invite(text, text) from public, anon;
grant execute on function public.dpdp_withdraw_owner_invite(text, text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 8c. Owner-only: invite a person as a PENDING owner of an EXISTING
--     organisation. Needed because owner rows were only ever created for a
--     brand-new organisation; without this, an organisation whose owner
--     withdrew or lost the invitation could not get an owner back.
--     Rules:
--       - the caller must be an active owner of p_org_id (dpdp__caller_membership);
--       - an active member is refused; a person already waiting as STAFF is refused;
--       - a live owner invitation (14 days or less old) to that e-mail is refused,
--         so there is one live owner invitation per e-mail address;
--       - an expired owner invitation, or a revoked row (staff or owner), is re-opened
--         as a pending owner with a new 14-day window and can_sign = false;
--       - the 50-waiting cap applies, and expired owner invitations do not count;
--       - no e-mail is sent: the invitee sees it after signing in (section 8).
-- ---------------------------------------------------------------------
create or replace function public.dpdp_invite_owner(p_org_id text, p_email text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_t dpdp.membership;
  v_email text := lower(trim(coalesce(p_email, '')));
  v_identity text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_waiting int;
  v_id text;
  v_owner_email text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or v_m.level <> 'owner' then
    raise exception 'Only an owner of this organisation can invite an owner' using errcode = '42501';
  end if;
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'An e-mail address is required' using errcode = '22023';
  end if;

  -- Same per-organisation lock as the join, so the waiting count is taken one call at a time.
  perform pg_advisory_xact_lock(hashtext('dpdp-cap:' || v_m.org_id));

  v_identity := public.dpdp__find_or_create_identity(v_email);
  select m.* into v_t from dpdp.membership m
  where m.identity_id = v_identity and m.org_id = v_m.org_id
  for update;

  if v_t.id is not null and v_t.state = 'active' then
    raise exception 'That person is already an active member of this organisation' using errcode = '22023';
  end if;
  if v_t.id is not null and v_t.state = 'pending' and v_t.level = 'staff' then
    raise exception 'That person is waiting to join as staff. Approve or decline that request first' using errcode = '22023';
  end if;
  if v_t.id is not null and v_t.state = 'pending' and v_t.created_at > v_now - interval '14 days' then
    raise exception 'An owner invitation to that e-mail address is already waiting' using errcode = '22023';
  end if;

  select count(*) into v_waiting from dpdp.membership m
  where m.org_id = v_m.org_id and m.state = 'pending'
    and not (m.level = 'owner' and m.created_at <= v_now - interval '14 days');
  if v_waiting >= 50 then
    raise exception 'This organisation already has 50 requests or invitations waiting. An owner must decide some of them first' using errcode = '53400';
  end if;

  if v_t.id is not null then
    update dpdp.membership set state = 'pending', level = 'owner', can_sign = false, created_at = v_now, revoked_at = null
    where id = v_t.id returning id into v_id;
  else
    v_id := replace(gen_random_uuid()::text, '-', '');
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state, created_at)
    values (v_id, v_identity, v_m.org_id, 'owner', 'invited', 'pending', v_now);
  end if;

  select i.primary_email into v_owner_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, v_owner_email, 'owner_invite_sent',
    'Owner invited ' || v_email || ' as an owner (waiting for them to accept, 14 days)', 'invited');

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'membershipId', v_id, 'expiresAt', v_now + interval '14 days');
end
$$;

revoke all on function public.dpdp_invite_owner(text, text) from public, anon;
grant execute on function public.dpdp_invite_owner(text, text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 9. Monday-digest helper (service_role only). Body copied from 0657. Changes:
--    a code past its expiry is replaced with one that lasts 7 days; a code an
--    owner REVOKED (revoked_at set) is NOT replaced here, so a revoke stays a
--    revoke until an owner issues a new code. Random bytes from pgcrypto instead
--    of random(). The caller runs this before the digest (index.ts:349); if the
--    call fails, the digest is still built and sent (index.ts:348-352). What an
--    owner's digest carries is decided by section 11, not by this function.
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
        v_code := v_code || substr(v_alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1);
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

  -- Issue a code only when the org has none that is live (not expired, not revoked),
  -- and no owner revoke is on record. A revoked code is left alone: an owner issues
  -- the next one (dpdp_my_org_invite_link).
  if not exists (select 1 from dpdp.org_invite oi where oi.org_id = p_org_id
      and (oi.revoked_at is not null
           or oi.expires_at is null or oi.expires_at > (clock_timestamp() at time zone 'UTC'))) then
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_code := '';
      for v_i in 1..8 loop
        v_code := v_code || substr(v_alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1);
      end loop;
      exit when not exists (select 1 from dpdp.org_invite oi where oi.code = v_code);
      exit when v_try >= 10;
    end loop;
    if v_try < 10 then
      insert into dpdp.org_invite as oi (org_id, code, expires_at)
      values (p_org_id, v_code, (clock_timestamp() at time zone 'UTC') + interval '7 days')
      on conflict (org_id) do update set code = excluded.code, expires_at = excluded.expires_at, revoked_at = null
      where oi.expires_at is not null and oi.expires_at <= (clock_timestamp() at time zone 'UTC');
    end if;
  end if;
end
$$;

revoke all on function public.dpdp_timer_ensure_link_codes(text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_timer_ensure_link_codes(text) to service_role;

-- ---------------------------------------------------------------------
-- 10. Invoice and receipt e-mail details (used by dpdp-invoice-email and
--     dpdp-pay). Body copied from 0660. The change is the owner row: 0660
--     joined EVERY owner row of the organisation with no state filter (one
--     output row per owner; the caller took the first). Now a LATERAL subquery
--     picks ONE row per payment: the oldest ACTIVE owner (created_at, then id).
--     A pending owner is never picked. If no active owner exists, the row
--     still comes back with ownerEmail null (see dpdp-pay and dpdp-invoice-email).
-- ---------------------------------------------------------------------
create or replace function public.dpdp_timer_invoice_details(p_payment_id text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'paymentId', p.id,
    'orgId', p.org_id,
    'orgName', o.name,
    'plan', p.plan,
    'interval', p."interval",
    'amountPaise', p.amount_paise,
    'periodStart', p.period_start,
    'confirmedAt', p.confirmed_at,
    'confirmedNote', p.confirmed_note,
    'ownerMembershipId', m.id,
    'ownerIdentityId', m.identity_id,
    'ownerEmail', ie.email
  )
  from dpdp.payment p
  join dpdp.organisation o on o.id = p.org_id
  left join lateral (
    select om.id, om.identity_id
    from dpdp.membership om
    where om.org_id = p.org_id and om.level = 'owner' and om.state = 'active'
    order by om.created_at asc, om.id asc
    limit 1
  ) m on true
  left join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where p.id = p_payment_id
$$;

-- ---------------------------------------------------------------------
-- 11. The invite code the Monday digest may carry (service_role only).
--     Returns the organisation's code only while it is live: not revoked
--     (revoked_at is null) and not past its expiry. The digest SQL (0657,
--     not changed here) still returns the STORED code, so the Edge Function
--     replaces it with this value (supabase/functions/dpdp-monday-email/index.ts,
--     the dpdp_timer_live_invite_code call). A null result means no invite line
--     in any digest of that organisation. Added so that a revoke reaches the
--     owner's e-mail as a revoke (review A3-1).
-- ---------------------------------------------------------------------
create or replace function public.dpdp_timer_live_invite_code(p_org_id text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select oi.code from dpdp.org_invite oi
  where oi.org_id = p_org_id and oi.revoked_at is null
    and (oi.expires_at is null or oi.expires_at > (clock_timestamp() at time zone 'UTC'))
$$;

revoke all on function public.dpdp_timer_live_invite_code(text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_timer_live_invite_code(text) to service_role;
