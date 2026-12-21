-- Rollback for 0764_dpdp_invite_pending_approval.sql (P07 DPDP, app 0.3.0).
-- Restores the function bodies that 0657, 0609 (renamed by 0734) and 0660 defined.
-- NOT RUN anywhere. Run by the owner only, on the live project, with approval.
--
-- Step 0 has two parts.
--  (a) A guard. The old join code treats any existing membership row as
--      "already a member" and does not check its state, so a pending row left
--      behind would block a person from joining again. The guard stops the
--      rollback while any pending row exists: an owner approves or declines
--      each pending staff request, and withdraws each pending owner invitation
--      (dpdp_withdraw_owner_invite). The guard counts both kinds.
--  (b) Invite codes. The old code ignores expiry, so an expired or revoked code
--      would work again. Those rows are deleted before the expiry column is
--      dropped (step 6). A live code (not yet expired) is kept, and after the
--      rollback it never expires.
-- No membership row is activated or deleted here.
--
-- How to run it: with psql, not by pasting it into an SQL editor. The line
-- "\set ON_ERROR_STOP on" below is a psql meta-command, and only psql runs it:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql
-- The file sets ON_ERROR_STOP itself and wraps every step in one transaction
-- (begin ... commit at the top and bottom). So when the step 0 guard raises, psql
-- stops and the earlier statements are rolled back too. Without this, a guard
-- that raised would not stop the rest of the file (B3-M2).
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_n int;
begin
  select count(*) into v_n from dpdp.membership where state = 'pending';
  if v_n > 0 then
    raise exception 'Rollback stopped: % pending row(s) exist. Approve or decline pending staff and withdraw pending owner invitations first.', v_n;
  end if;
end
$$;

delete from dpdp.org_invite
where expires_at is not null and expires_at <= (clock_timestamp() at time zone 'UTC');

-- Step 1: restore the 0657 bodies (no expiry, join makes an ACTIVE staff row).
create or replace function public.dpdp_my_org_invite_link(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_code text;
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_try int := 0;
  v_i int;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;

  select oi.code into v_code from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  if v_code is not null then
    return jsonb_build_object('code', v_code);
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

  insert into dpdp.org_invite (org_id, code) values (v_m.org_id, v_code)
  on conflict (org_id) do nothing;
  select oi.code into v_code from dpdp.org_invite oi where oi.org_id = v_m.org_id;

  return jsonb_build_object('code', v_code);
end
$$;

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
  v_m dpdp.membership;
begin
  if v_email = '' then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if v_code = '' then
    raise exception 'An invite link is required' using errcode = '22023';
  end if;

  select oi.org_id into v_org_id from dpdp.org_invite oi where upper(oi.code) = v_code;
  if v_org_id is null then
    raise exception 'That invite link is not valid' using errcode = '22023';
  end if;

  v_identity := public.dpdp__find_or_create_identity(v_email);

  select m.* into v_m from dpdp.membership m
  where m.identity_id = v_identity and m.org_id = v_org_id
  order by m.created_at desc limit 1;
  if v_m.id is not null then
    return jsonb_build_object('ok', true, 'orgId', v_org_id, 'membershipId', v_m.id, 'alreadyMember', true);
  end if;

  v_m.id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.membership (id, identity_id, org_id, level, joined_via)
  values (v_m.id, v_identity, v_org_id, 'staff', 'invited');

  perform public.dpdp__append_event(v_org_id, v_identity, v_email, 'membership_joined', v_email || ' joined via an invite link', 'invited');

  return jsonb_build_object('ok', true, 'orgId', v_org_id, 'membershipId', v_m.id, 'alreadyMember', false);
end
$$;

-- Step 2: restore the 0657 Monday-digest helper (no expiry handling).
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
      exit when v_try >= 10;
    end loop;
    if v_try < 10 then
      insert into dpdp.referral (identity_id, code, consented_at, state)
      values (v_identity, v_code, (clock_timestamp() at time zone 'UTC'), 'active')
      on conflict (identity_id) do nothing;
    end if;
  end loop;

  if not exists (select 1 from dpdp.org_invite oi where oi.org_id = p_org_id) then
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
      insert into dpdp.org_invite (org_id, code) values (p_org_id, v_code) on conflict (org_id) do nothing;
    end if;
  end if;
end
$$;

-- Step 3: restore the 0609 core (owner e-mail becomes an ACTIVE owner with can_sign).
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
    insert into dpdp.membership (id, identity_id, org_id, level, joined_via)
    values (v_owner_membership_id, v_owner_identity, v_org_id, 'owner', 'invited');
    update dpdp.membership set can_sign = true where id = v_owner_membership_id;
    perform public.dpdp__append_event(v_org_id, v_identity, v_label, 'membership_named_in_role', 'Named ' || v_owner || ' as owner');
  end if;

  return jsonb_build_object('ok', true, 'orgId', v_org_id, 'slug', v_slug, 'jobs', v_jobs, 'ownerMembershipId', v_owner_membership_id);
end
$$;

-- Step 4: restore the 0660 invoice-details body (it picks the owner without a state filter).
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
  left join dpdp.membership m on m.org_id = p.org_id and m.level = 'owner'
  left join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where p.id = p_payment_id
$$;

-- Step 5: remove the functions this migration added, then the expiry column.
drop function if exists public.dpdp_list_pending_members(text);
drop function if exists public.dpdp_approve_member(text, text);
drop function if exists public.dpdp_decline_member(text, text);
drop function if exists public.dpdp_revoke_org_invite(text);
drop function if exists public.dpdp_my_pending_owner_invites();
drop function if exists public.dpdp_accept_owner_invite(text);
drop function if exists public.dpdp_withdraw_owner_invite(text, text);
drop function if exists public.dpdp_invite_owner(text, text);
drop function if exists public.dpdp_timer_live_invite_code(text);

-- Step 6: the revoke time column added by section 1 of 0764 (no restored body reads it).
alter table dpdp.org_invite drop column if exists revoked_at;
alter table dpdp.org_invite drop column if exists expires_at;

commit;
