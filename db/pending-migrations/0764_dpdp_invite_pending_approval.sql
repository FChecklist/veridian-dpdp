-- Migration 0764 (P07 DPDP, security fix). Project P07 DPDP, app version 0.3.2.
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
--  8. The AI link's people list (section 12) and the platform's owner listing
--     (section 13) show ACTIVE members only. A revoked code is refused by the join
--     too (section 3), not only through its expiry.
--  9. The AI link's job rows (section 14) never show a PENDING assignee's e-mail.
--     Before, the e-mail showed when hide-emails was off, whatever the assignee's state.
--
-- Not in this file: migration 0768 (db/pending-migrations/0768_*.sql) removes
-- INSERT, UPDATE and DELETE on dpdp.membership from app_runtime. Apply it after this file.
--
-- Rules followed: public schema only, SECURITY DEFINER, search_path = '',
-- caller resolved on the server. Writes append dpdp events;
-- dpdp__create_client_org_core appends three directly. Every function here is either new,
-- or a full create-or-replace of a body copied from the file named in its comment,
-- with the changes listed in that comment. Re-running this file is safe (IF NOT
-- EXISTS, CREATE OR REPLACE, ON CONFLICT, and the backfill touches only NULL expiries).
-- The whole file is one transaction (begin; ... commit; at the first and last
-- lines), as the down file is. No reference up file has a wrapper; this is the
-- same style as the down file in this change.
--
-- Bodies copied from: dpdp_my_org_invite_link, dpdp_join_org_via_invite and
-- dpdp_timer_ensure_link_codes from the LIVE function bodies (read 2026-12-24),
-- not from 0657. Live stores invite codes ENCRYPTED: trigger org_invite_protect
-- puts 'enc1:...' in dpdp.org_invite.code and a keyed digest in code_hash. So a
-- code is found by code_hash = dpdp.invite_code_hash(<typed code>) and shown
-- with dpdp.payout_dec(code). Those objects are not created here; the file stops
-- if they are missing (the test chain adds them: db/tests/live_invite_encryption.sql).
-- dpdp_ai_link_register from .../0720_dpdp_ai_link_hide_emails_default.sql (section 12, one filter added);
-- dpdp_owner_pending_claims from .../0735_dpdp_test_live_mode_profile_capture.sql (section 13, one filter added);
-- dpdp__create_client_org_core from .../0609_dpdp_wo011_step5_rpc.sql (renamed
-- by 0734, body unchanged there); dpdp_timer_invoice_details from .../0660_dpdp_invoice_email_kind.sql.
-- dpdp__ai_link_job_rows from .../0610_dpdp_wo013_ai_work_link.sql (section 14, one condition added).
-- dpdp_create_client_org (0755) is not changed.

\set ON_ERROR_STOP on
begin;

-- 0. Stop unless the live invite-code encryption is present.
do $$
begin
  if to_regprocedure('dpdp.invite_code_hash(text)') is null or to_regprocedure('dpdp.payout_dec(text)') is null
     or not exists (select 1 from pg_trigger where tgrelid = 'dpdp.org_invite'::regclass and tgname = 'org_invite_protect') then
    raise exception '0764 needs the live invite-code encryption (dpdp.invite_code_hash, dpdp.payout_dec, trigger org_invite_protect)';
  end if;
end
$$;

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

  select dpdp.payout_dec(oi.code), oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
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
    exit when not exists (select 1 from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code));
    if v_try >= 10 then
      raise exception 'Could not generate an invite link, try again' using errcode = 'P0001';
    end if;
  end loop;

  -- ON CONFLICT: a live code written by a concurrent call is kept, not overwritten.
  -- code_hash must be copied too: the insert trigger has already encrypted excluded.code,
  -- so the update trigger leaves the digest alone.
  insert into dpdp.org_invite as oi (org_id, code, expires_at) values (v_m.org_id, v_code, v_now + interval '7 days')
  on conflict (org_id) do update set code = excluded.code, code_hash = excluded.code_hash, expires_at = excluded.expires_at, revoked_at = null
  where oi.expires_at is null or oi.expires_at <= v_now;

  select dpdp.payout_dec(oi.code), oi.expires_at into v_code, v_expires from dpdp.org_invite oi where oi.org_id = v_m.org_id;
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

  -- A revoked code is refused here too. Revoke also sets expires_at to now (section 6), so this is a second guard (review A4-I3).
  select oi.org_id, oi.expires_at into v_org_id, v_expires from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code) and oi.revoked_at is null;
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

  -- No e-mail address in the event text or the actor label (fix round 2, M3): event rows are hash-chained and
  -- cannot be rewritten, so an address written here could never be erased. The person is linked only through
  -- actor_identity_id, which dpdp.erase_person sets to null.
  perform public.dpdp__append_event(v_org_id, v_identity, 'A person joining by invite link', 'membership_requested',
    'A person asked to join via an invite link (waiting for an owner to approve), request ' || v_m.id, 'invited');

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

  -- Event text names the request id, never an e-mail address (see the join event above).
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'An owner', 'membership_approved',
    'Owner approved join request ' || v_t.id, 'approved');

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

  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'An owner', 'membership_declined',
    'Owner declined join request ' || v_t.id, 'declined');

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
    perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'An owner', 'invite_revoked',
      'Owner revoked the invite link', 'revoked');
  end if;

  return jsonb_build_object('ok', true, 'orgId', v_m.org_id, 'revoked', v_n > 0);
end
$$;

revoke all on function public.dpdp_revoke_org_invite(text) from public, anon;
grant execute on function public.dpdp_revoke_org_invite(text) to authenticated, app_runtime;

-- ---------------------------------------------------------------------
-- 7. Client creation: the owner e-mail becomes a PENDING owner (no access,
--    no can_sign). Body copied from 0609 (renamed by 0734 to the name used
--    here; 0609 defines it as dpdp_create_client_org). The changes against the
--    0609 body are these, and only these:
--    (a) the function name (the 0734 rename, kept here);
--    (b) the keyword "volatile" is written out. It is the PostgreSQL default,
--        so it changes nothing at run time;
--    (c) the owner row is inserted with state 'pending', and the statement that
--        set can_sign = true is removed (can_sign is granted at acceptance);
--    (d) the owner event text is 'Invited ... (no access until they accept)'
--        where 0609 wrote 'Named ... as owner';
--    (e) two comment lines are added above the owner insert.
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
  v_label := 'The accountant partner';  -- a role label, not the e-mail address (erasure cannot rewrite event rows)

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
  perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'membership_named_in_role', 'Named the creating member as CA partner');

  if v_owner <> '' then
    v_owner_identity := public.dpdp__find_or_create_identity(v_owner);
    v_owner_membership_id := replace(gen_random_uuid()::text, '-', '');
    -- PENDING until this person signs in and accepts (dpdp_accept_owner_invite).
    -- No can_sign here: it is granted at acceptance.
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state)
    values (v_owner_membership_id, v_owner_identity, v_org_id, 'owner', 'invited', 'pending');
    perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'membership_named_in_role', 'Invited an owner (no access until they accept), membership ' || v_owner_membership_id);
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

  perform public.dpdp__append_event(p_org_id, v_identity, 'A new owner', 'owner_invite_accepted',
    'An owner invitation was accepted, membership ' || v_id, 'accepted');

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

  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'An owner', 'owner_invite_withdrawn',
    'Owner withdrew owner invitation ' || v_t.id, 'withdrawn');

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

  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'An owner', 'owner_invite_sent',
    'Owner invited a person as an owner (waiting for them to accept, 14 days), membership ' || v_id, 'invited');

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
      exit when not exists (select 1 from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code));
      exit when v_try >= 10;
    end loop;
    if v_try < 10 then
      insert into dpdp.org_invite as oi (org_id, code, expires_at)
      values (p_org_id, v_code, (clock_timestamp() at time zone 'UTC') + interval '7 days')
      on conflict (org_id) do update set code = excluded.code, code_hash = excluded.code_hash, expires_at = excluded.expires_at, revoked_at = null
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
  select dpdp.payout_dec(oi.code) from dpdp.org_invite oi
  where oi.org_id = p_org_id and oi.revoked_at is null
    and (oi.expires_at is null or oi.expires_at > (clock_timestamp() at time zone 'UTC'))
$$;

revoke all on function public.dpdp_timer_live_invite_code(text) from public, anon, authenticated, app_runtime;
grant execute on function public.dpdp_timer_live_invite_code(text) to service_role;

-- ---------------------------------------------------------------------
-- 12. The AI link's "people" list shows ACTIVE members only (review B4-M2).
--     dpdp_ai_link_register, section 'people'. The body is the latest definition
--     (0720_dpdp_ai_link_hide_emails_default.sql, lines 139-232), copied verbatim
--     except for ONE added filter: "and m.state = 'active'" on the people query.
--     Before this, a pending person was listed to an owner, coordinator,
--     Grievance Officer or CA link holder, with their e-mail when hide-emails
--     was off. A link holder is always an active member (dpdp__ai_link_for_token),
--     so the holder's own row is still listed. The down file restores the 0720 body.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_ai_link_register(p_token text, p_kind text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_org text;
  v_kind text;
  v_k text := lower(trim(coalesce(p_kind, '')));
  v_out jsonb;
begin
  v_l := public.dpdp__ai_link_for_token(p_token);
  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  v_org := v_m.org_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);
  if v_kind is null or v_kind not in ('owner', 'coord', 'go', 'ca') then
    raise exception 'This part of the organisation is for the owner, the DPDP coordinator, the Grievance Officer or the CA firm. This link''s person sees only their own jobs: use GET /jobs.' using errcode = '42501';
  end if;

  if v_k = 'data-map' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'category', c.category, 'subjectGroup', c.subject_group, 'childrenData', c.is_children_data,
      'locations', (select coalesce(jsonb_agg(jsonb_build_object('system', l.system_name, 'where', l.physical_location, 'holderKind', l.holder_kind::text, 'state', l.state::text, 'confirmedAt', l.confirmed_at) order by l.system_name), '[]'::jsonb) from dpdp.data_location l where l.category_id = c.id)
    ) order by c.category), '[]'::jsonb) into v_out from dpdp.data_category c where c.org_id = v_org;

  elsif v_k = 'notices' then
    select coalesce(jsonb_agg(jsonb_build_object('docKind', n.doc_kind::text, 'version', n.version, 'releasedOn', n.released_on, 'effectiveFrom', n.effective_from, 'effectiveTo', n.effective_to, 'languages', n.languages, 'state', n.state::text) order by n.released_on desc nulls last), '[]'::jsonb)
      into v_out from dpdp.notice_version n where n.org_id = v_org;

  elsif v_k = 'people' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'who', case when v_l.hide_emails and m.id <> v_m.id then m.level::text else i.primary_email end,
      'isYou', m.id = v_m.id, 'level', m.level::text, 'role', public.dpdp__viewer_kind(m.id), 'canSign', m.can_sign, 'state', m.state::text, 'joinedVia', m.joined_via::text
    ) order by m.created_at), '[]'::jsonb)
      into v_out from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = v_org and m.state = 'active';

  elsif v_k = 'rights' then
    select jsonb_build_object(
      'byState', (select coalesce(jsonb_object_agg(s.state, s.n), '{}'::jsonb) from (select r.state::text as state, count(*) as n from dpdp.rights_request r where r.org_id = v_org group by 1) s),
      'open', (select coalesce(jsonb_agg(jsonb_build_object('ref', r.ref, 'kind', r.kind::text, 'receivedAt', r.received_at, 'dueAt', r.due_at, 'state', r.state::text, 'overdue', r.due_at < (clock_timestamp() at time zone 'UTC')) order by r.due_at), '[]'::jsonb) from dpdp.rights_request r where r.org_id = v_org and r.answered_at is null)
    ) into v_out;

  elsif v_k = 'grievances' then
    select coalesce(jsonb_agg(jsonb_build_object('ref', g.ref, 'tier', g.tier::text, 'state', g.state::text, 'officerDueAt', g.officer_due_at, 'reviewerDueAt', g.reviewer_due_at) order by g.officer_due_at), '[]'::jsonb)
      into v_out from dpdp.grievance g where g.org_id = v_org;

  elsif v_k = 'breach' then
    select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'becameAwareAt', b.became_aware_at, 'deadlineAt', b.deadline_at, 'peopleAffected', b.scope_person_count, 'boardNotifiedAt', b.board_notified_at, 'individualsNotifiedAt', b.individuals_notified_at, 'state', b.state::text) order by b.became_aware_at desc), '[]'::jsonb)
      into v_out from dpdp.breach b where b.org_id = v_org;

  elsif v_k = 'public-page' then
    select jsonb_build_object(
      'page', (select jsonb_build_object('slug', p.slug, 'isLive', p.is_live, 'verifiedVia', p.verified_via::text, 'lastGeneratedAt', p.last_generated_at) from dpdp.public_page p where p.org_id = v_org),
      'grievanceOfficer', (select jsonb_build_object('role', 'Grievance Officer', 'appointmentMode', go.appointment_mode::text, 'publishedSince', go.published_since) from dpdp.grievance_officer go where go.org_id = v_org and go.superseded_at is null order by go.published_since desc nulls last limit 1)
    ) into v_out;

  elsif v_k = 'processors' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'direction', case when r.from_org = v_org then 'we share data with' else 'shares data with us' end,
      'firm', o.name, 'kind', r.kind::text, 'agreementSignedAt', r.agreement_signed_at, 'scope', r.scope, 'startedAt', r.started_at, 'endedAt', r.ended_at
    ) order by r.started_at desc nulls last), '[]'::jsonb)
      into v_out from dpdp.relationship r join dpdp.organisation o on o.id = case when r.from_org = v_org then r.to_org else r.from_org end
      where r.from_org = v_org or r.to_org = v_org;

  elsif v_k = 'groups' then
    select jsonb_build_object(
      'principalGroups', (select coalesce(jsonb_agg(jsonb_build_object('label', pg.label, 'estimatedCount', pg.est_count) order by pg.label), '[]'::jsonb) from dpdp.principal_group pg where pg.org_id = v_org),
      'consentCampaigns', (select coalesce(jsonb_agg(jsonb_build_object('sentAt', cc.sent_at, 'channel', cc.channel::text,
          'sent', (select count(*) from dpdp.consent_token t where t.campaign_id = cc.id),
          'opened', (select count(*) from dpdp.consent_token t where t.campaign_id = cc.id and t.opened_at is not null),
          'answered', (select count(*) from dpdp.consent_token t where t.campaign_id = cc.id and t.acted_at is not null)) order by cc.sent_at desc), '[]'::jsonb) from dpdp.consent_campaign cc where cc.org_id = v_org)
    ) into v_out;

  elsif v_k = 'proof' then
    select coalesce(jsonb_agg(jsonb_build_object('jobId', a.obligation_id, 'files', a.n, 'accepted', a.accepted, 'latestUploadedAt', a.latest) order by a.latest desc), '[]'::jsonb)
      into v_out from (
        select x.obligation_id, count(*) as n, count(*) filter (where x.accepted_by is not null) as accepted, max(x.t_uploaded) as latest
        from dpdp.artefact x where x.org_id = v_org and x.deleted_at is null group by x.obligation_id
      ) a;

  elsif v_k = 'plan' then
    select jsonb_build_object('band', s.band_key, 'state', s.state::text, 'interval', s."interval"::text, 'seatsUsed', s.seats_used, 'trialEndsAt', s.trial_ends_at)
      into v_out from dpdp.subscription s where s.org_id = v_org;
    v_out := coalesce(v_out, '{}'::jsonb);

  else
    raise exception 'Unknown register "%". Use one of: data-map, notices, people, rights, grievances, breach, public-page, processors, groups, proof, plan.', coalesce(p_kind, '') using errcode = '22023';
  end if;

  return jsonb_build_object('kind', v_k, 'data', coalesce(v_out, '[]'::jsonb));
end
$$;

-- ---------------------------------------------------------------------
-- 13. dpdp_owner_pending_claims lists the organisation's ACTIVE owner only (review A4-M3).
--     Body copied verbatim from 0735_dpdp_test_live_mode_profile_capture.sql
--     (lines 555-578), with ONE added condition on the owner join:
--     "and m.state = 'active'". Before this, a pending owner's e-mail (ownerEmail)
--     could appear in the platform operator's listing. An organisation whose only
--     owner is pending now shows ownerEmail null. The down file restores the 0735 body.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_owner_pending_claims()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select case when public.dpdp__is_platform_admin() then coalesce(jsonb_agg(jsonb_build_object(
    'orgId', o.id,
    'orgName', o.name,
    'product', o.product,
    'interval', s.self_declared_interval,
    'amountPaise', s.self_declared_amount_paise,
    'reference', s.self_declared_reference,
    'proofPath', s.self_declared_proof_path,
    'note', s.self_declared_note,
    'declaredAt', s.self_declared_at,
    'ownerEmail', ie.email
  ) order by s.self_declared_at asc), '[]'::jsonb)
  else (select null::jsonb where public.dpdp__require_platform_admin()) end
  from dpdp.subscription s
  join dpdp.organisation o on o.id = s.org_id
  left join dpdp.membership m on m.org_id = s.org_id and m.level = 'owner' and m.state = 'active'
  left join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where s.state = 'awaiting_confirmation' and not dpdp.org_is_test(s.org_id)
$$;

-- ---------------------------------------------------------------------
-- 14. The AI link's job rows never show a PENDING assignee's e-mail (review B5 m-1).
-- Body copied verbatim from 0610_dpdp_wo013_ai_work_link.sql (lines 229-301), with ONE
-- condition added to the "by" column (the line that starts "when o.assigned_person_id
-- = v_m.identity_id or"). The assignee's e-mail is shown only when the link holder is
-- that assignee, or when hide-emails is off AND the assignee has an ACTIVE membership in
-- the same organisation. Anyone else gets the owner label or the role label instead.
-- Before this change, a pending assignee's e-mail was shown whenever hide-emails was off.
-- The down file restores the 0610 body.
-- ---------------------------------------------------------------------
create or replace function public.dpdp__ai_link_job_rows(p_link dpdp.ai_link)
returns setof dpdp.ai_job_row
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
  v_kind text;
  v_today date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  select m.* into v_m from dpdp.membership m where m.id = p_link.membership_id;
  if v_m.id is null then
    return;
  end if;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);

  return query
  with r as (
    select
      o.id,
      t.part,
      t.name as what,
      t.data_set as "dataSet",
      t.data_types as "dataTypes",
      t.law_codes as "lawCodes",
      case
        when o.assigned_staff_group_id is not null then (select g.label from dpdp.staff_group g where g.id = o.assigned_staff_group_id)
        when o.assigned_person_id is null then null
        when o.assigned_person_id = v_m.identity_id or (not p_link.hide_emails and exists (select 1 from dpdp.membership am where am.identity_id = o.assigned_person_id and am.org_id = o.org_id and am.state = 'active')) then (select i.primary_email from dpdp.identity i where i.id = o.assigned_person_id)
        when exists (select 1 from dpdp.membership pm where pm.identity_id = o.assigned_person_id and pm.org_id = o.org_id and pm.level = 'owner') then 'the owner'
        else coalesce(t.role_tag, 'a member')
      end as by,
      coalesce(o.assigned_staff_group_id is null and o.assigned_person_id = v_m.identity_id, false) as "byIsYou",
      (o.assigned_staff_group_id is not null) as "isGroup",
      case when o.assigned_staff_group_id is not null then o.progress_done end as "groupDone",
      case when o.assigned_staff_group_id is not null then o.progress_total end as "groupTotal",
      (o.assigned_staff_group_id is not null and exists (
        select 1 from dpdp.staff_group_member sgm where sgm.group_id = o.assigned_staff_group_id and sgm.membership_id = v_m.id
      )) as in_group,
      o.due_on as due,
      (o.state in ('closed', 'submitted')) as yes,
      (o.state = 'not_applicable') as na,
      o.depends_on_obligation_id as "dependsOnObligationId",
      o.assigned_person_id as person_id,
      t.key as template_key
    from dpdp.obligation o
    join dpdp.obligation_template t on t.id = o.template_id
    where o.org_id = v_m.org_id
  )
  select
    r.id, r.part, r.what, r."dataSet", r."dataTypes", r."lawCodes",
    r.by, r."byIsYou", r."isGroup", r."groupDone", r."groupTotal",
    r.due, r.yes, r.na, r."dependsOnObligationId",
    case
      when r.na then 'not applicable'
      when r.yes then 'done'
      when r.due < v_today then 'late'
      when r.due = v_today then 'due today'
      else 'open'
    end as status,
    case when not r.na and not r.yes and r.due < v_today then (v_today - r.due) else 0 end as "daysLate",
    (not r.na and not r.yes and r.due < v_today) as late,
    dpdp.required_today(r."lawCodes") as "requiredToday",
    r.template_key
  from r
  where v_kind not in ('staff', 'parent')
     or r.person_id = v_m.identity_id
     or r.in_group
  order by r.template_key;
end
$$;

commit;
