-- Test database only. The invite-code encryption that exists on the LIVE project but in no
-- migration file of this repo, copied from the live catalog on 2026-12-24: column code_hash,
-- dpdp.invite_code_hash, trigger org_invite_protect, and the three live functions that use them.
-- dpdp.payout_key / payout_enc / payout_dec come from reference file 0723. The key is the fixed
-- test placeholder that bootstrap.sql puts in the vault stand-in. Never run this on a live project.
\set ON_ERROR_STOP on

alter table dpdp.org_invite add column if not exists code_hash text;
create unique index if not exists org_invite_code_hash_key on dpdp.org_invite (code_hash);

create or replace function dpdp.invite_code_hash(p_code text)
returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  return encode(extensions.hmac(convert_to(upper(btrim(coalesce(p_code, ''))), 'UTF8'), convert_to(dpdp.payout_key(), 'UTF8'), 'sha256'), 'hex');
end
$$;
revoke all on function dpdp.invite_code_hash(text) from public, anon, authenticated;

create or replace function dpdp.org_invite_protect()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.code is not null and left(new.code, 5) <> 'enc1:' then
    new.code_hash := dpdp.invite_code_hash(new.code);
    new.code := dpdp.payout_enc(new.code);
  end if;
  return new;
end
$$;

drop trigger if exists org_invite_protect on dpdp.org_invite;
create trigger org_invite_protect before insert or update of code on dpdp.org_invite
  for each row execute function dpdp.org_invite_protect();

-- Rows written by the reference chain before the trigger existed.
update dpdp.org_invite set code = code;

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

  select dpdp.payout_dec(oi.code) into v_code from dpdp.org_invite oi where oi.org_id = v_m.org_id;
  if v_code is not null then
    return jsonb_build_object('code', v_code);
  end if;

  loop
    v_try := v_try + 1;
    v_code := '';
    for v_i in 1..8 loop
      v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code));
    if v_try >= 10 then
      raise exception 'Could not generate an invite link, try again' using errcode = 'P0001';
    end if;
  end loop;

  insert into dpdp.org_invite (org_id, code) values (v_m.org_id, v_code)
  on conflict (org_id) do nothing;
  -- A concurrent first call may have won the insert: read back whichever code stuck.
  select dpdp.payout_dec(oi.code) into v_code from dpdp.org_invite oi where oi.org_id = v_m.org_id;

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

  select oi.org_id into v_org_id from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code);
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

  if not exists (select 1 from dpdp.org_invite oi where oi.org_id = p_org_id) then
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_code := '';
      for v_i in 1..8 loop
        v_code := v_code || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::int, 1);
      end loop;
      exit when not exists (select 1 from dpdp.org_invite oi where oi.code_hash = dpdp.invite_code_hash(v_code));
      exit when v_try >= 10;
    end loop;
    if v_try < 10 then
      insert into dpdp.org_invite (org_id, code) values (p_org_id, v_code) on conflict (org_id) do nothing;
    end if;
  end if;
end
$$;
