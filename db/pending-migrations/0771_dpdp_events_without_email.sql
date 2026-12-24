-- Migration 0771 (P07 DPDP). Apply AFTER 0770.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- What it does: seven functions stop writing e-mail addresses into NEW History rows (finding F-2). History is
-- hash-chained and append-only, so an address written there cannot be removed when a person is erased.
-- A role ("An owner", "A member", "a person") is written instead, as 0764 already does. actor_identity_id is
-- still stored. Old rows are not touched (owner decision D-EVENT).
-- Each body is a copy of its latest definition in this repo; only the arguments that become the History row
-- changed. CREATE OR REPLACE keeps the existing grants.
-- Before applying to the live project: compare each live body with the source file named above it.
--
-- Rollback: db/pending-migrations/down/0771_dpdp_events_without_email.down.sql

\set ON_ERROR_STOP on
begin;

-- dpdp_acknowledge_welcome: body from 0604_dpdp_wo011_step2_browser_rpc.sql
create or replace function public.dpdp_acknowledge_welcome(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  update dpdp.membership set first_visit_seen_at = (clock_timestamp() at time zone 'UTC') where id = v_m.id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'membership_first_visit_acknowledged', case when v_m.level = 'owner' then 'An owner' else 'A member' end || ' saw their DPDP jobs for the first time');
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_flag_not_me: body from 0604_dpdp_wo011_step2_browser_rpc.sql
create or replace function public.dpdp_flag_not_me(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  update dpdp.membership set first_visit_seen_at = v_now, said_not_me_at = v_now where id = v_m.id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'membership_said_not_me', case when v_m.level = 'owner' then 'An owner' else 'A member' end || ' said this isn''t them -- needs reassigning');
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_owner_confirm_setup: body from 0609_dpdp_wo011_step5_rpc.sql
create or replace function public.dpdp_owner_confirm_setup(p_org_id text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_org dpdp.organisation;
  v_email text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_m.level <> 'owner' then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  select o.* into v_org from dpdp.organisation o where o.id = v_m.org_id;
  if v_org.set_up_by_membership_id is null then
    raise exception 'Nothing to confirm — this organisation was set up by its owner' using errcode = 'P0001';
  end if;
  if v_org.owner_confirmed_at is not null then
    return jsonb_build_object('ok', true, 'alreadyConfirmed', true);
  end if;
  update dpdp.organisation set owner_confirmed_at = v_now where id = v_org.id;
  update dpdp.membership set first_visit_seen_at = coalesce(first_visit_seen_at, v_now) where id = v_m.id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(v_org.id, v_m.identity_id, 'An owner', 'organisation_owner_confirmed', 'An owner' || ' confirmed the list their CA set up');
  return jsonb_build_object('ok', true, 'alreadyConfirmed', false);
end
$$;

-- dpdp_complete_owner_first_visit: body from 0605_dpdp_wo011_step3_owner_rpc.sql
create or replace function public.dpdp_complete_owner_first_visit(p_org_id text, p_assignments jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_m dpdp.membership;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_a jsonb;
  v_area text;
  v_na boolean;
  v_emails text[];
  v_addr text;
  v_matching int;
  v_is_group boolean;
  v_group_id text;
  v_person text;
  v_member dpdp.membership;
  v_member_count int;
  v_assigned int := 0;
  v_na_count int := 0;
begin
  v_identity := public.dpdp__caller_identity_id();
  if v_identity is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_m.level <> 'owner' then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'assignments must be a list' using errcode = '22023';
  end if;
  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;

  for v_a in select e.value from jsonb_array_elements(p_assignments) e loop
    v_area := v_a ->> 'area';
    if v_area is null or trim(v_area) = '' then
      continue;
    end if;
    v_na := coalesce((v_a ->> 'na')::boolean, false);
    -- Non-blank emails, trimmed and lowercased, in the order given (the
    -- person branch takes the first).
    select coalesce(array_agg(x.addr order by x.ord), '{}'::text[]) into v_emails
    from (
      select lower(trim(e.value)) as addr, e.ordinality as ord
      from jsonb_array_elements_text(
        case when jsonb_typeof(v_a -> 'emails') = 'array' then v_a -> 'emails' else '[]'::jsonb end
      ) with ordinality as e(value, ordinality)
      where trim(e.value) <> ''
    ) x;

    select count(*), bool_or(coalesce(t.applies_when -> 'grp' = 'true'::jsonb, false))
    into v_matching, v_is_group
    from dpdp.obligation o
    join dpdp.obligation_template t on t.id = o.template_id
    where o.org_id = v_m.org_id and t.role_tag = v_area;
    if v_matching = 0 then
      continue;
    end if;

    if v_na then
      update dpdp.obligation o
      set state = 'not_applicable', na_reason = 'Marked ‘doesn’t apply’ at first visit'
      from dpdp.obligation_template t
      where t.id = o.template_id and o.org_id = v_m.org_id and t.role_tag = v_area;
      perform public.dpdp__append_event(v_m.org_id, v_identity, 'An owner', 'obligation_not_my_job', 'Marked "' || v_area || '" as not applicable');
      v_na_count := v_na_count + 1;
      continue;
    end if;
    if coalesce(array_length(v_emails, 1), 0) = 0 then
      continue;
    end if;

    if v_is_group then
      select g.id into v_group_id
      from dpdp.staff_group g
      where g.org_id = v_m.org_id and g.label = v_area
      order by g.created_at asc
      limit 1;
      if v_group_id is null then
        v_group_id := replace(gen_random_uuid()::text, '-', '');
        insert into dpdp.staff_group (id, org_id, label) values (v_group_id, v_m.org_id, v_area);
      end if;
      foreach v_addr in array v_emails loop
        v_person := public.dpdp__find_or_create_identity(v_addr);
        v_member := public.dpdp__find_or_create_membership(v_m.org_id, v_person);
        insert into dpdp.staff_group_member (id, group_id, membership_id)
        select replace(gen_random_uuid()::text, '-', ''), v_group_id, v_member.id
        where not exists (
          select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_group_id and sgm.membership_id = v_member.id
        );
      end loop;
      select count(*) into v_member_count from dpdp.staff_group_member sgm where sgm.group_id = v_group_id;
      update dpdp.obligation o
      set assigned_staff_group_id = v_group_id, progress_total = greatest(v_member_count, 1)
      from dpdp.obligation_template t
      where t.id = o.template_id and o.org_id = v_m.org_id and t.role_tag = v_area;
      perform public.dpdp__append_event(
        v_m.org_id, v_identity, 'An owner', 'membership_named_in_role',
        'Named ' || (select count(distinct e) from unnest(v_emails) e) || ' people to "' || v_area || '"'
      );
      v_assigned := v_assigned + 1;
      continue;
    end if;

    v_addr := v_emails[1];
    v_person := public.dpdp__find_or_create_identity(v_addr);
    perform public.dpdp__find_or_create_membership(v_m.org_id, v_person);
    update dpdp.obligation o
    set assigned_person_id = v_person
    from dpdp.obligation_template t
    where t.id = o.template_id and o.org_id = v_m.org_id and t.role_tag = v_area;
    update dpdp.obligation o
    set state = 'closed', progress_done = o.progress_total, closed_at = v_now, closed_by = v_identity
    from dpdp.obligation_template t
    where t.id = o.template_id and o.org_id = v_m.org_id and t.role_tag = v_area
      and coalesce(t.applies_when -> 'fromArea' = 'true'::jsonb, false);
    perform public.dpdp__append_event(v_m.org_id, v_identity, 'An owner', 'membership_named_in_role', 'Named a person as ' || v_area);
    v_assigned := v_assigned + 1;
  end loop;

  update dpdp.membership set first_visit_seen_at = v_now where id = v_m.id;
  return jsonb_build_object('ok', true, 'assigned', v_assigned, 'notApplicable', v_na_count);
end
$$;

-- dpdp_assign_person: body from 0666_dpdp_page_job_controls.sql
create or replace function public.dpdp_assign_person(p_obligation_id text, p_email text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_addr text := lower(trim(coalesce(p_email, '')));
  v_person text;
  v_name text;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id for update;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_m.level <> 'owner' then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  if v_addr = '' then
    raise exception 'An email address is required' using errcode = '22023';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if v_o.state = 'not_applicable' then
    raise exception 'Doesn''t apply' using errcode = 'P0001';
  end if;

  v_person := public.dpdp__find_or_create_identity(v_addr);
  perform public.dpdp__find_or_create_membership(v_o.org_id, v_person);
  update dpdp.obligation set assigned_person_id = v_person, state = 'open' where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, 'An owner', 'obligation_assigned', 'Assigned "' || coalesce(v_name, 'a job') || '" to a person');
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_confirm_ai_draft: body from 0610_dpdp_wo013_ai_work_link.sql
create or replace function public.dpdp_confirm_ai_draft(p_draft_id text, p_confirm_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_d dpdp.ai_draft;
  v_m dpdp.membership;
  v_email text;
  v_o dpdp.obligation;
  v_name text;
  v_target_email text;
  v_target_identity text;
  v_what text;
  v_detail text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select d.* into v_d from dpdp.ai_draft d where d.id = p_draft_id;
  if v_d.id is null or v_d.confirm_token_hash <> encode(sha256(convert_to(left(coalesce(p_confirm_token, ''), 256), 'UTF8')), 'hex') then
    raise exception 'This draft link is not valid' using errcode = '42501';
  end if;
  v_m := public.dpdp__caller_membership(v_d.org_id);
  if v_m.id is null or v_m.id <> v_d.membership_id then
    raise exception 'This draft was made from someone else''s AI link -- only they can confirm it' using errcode = '42501';
  end if;
  if v_d.confirmed_at is not null then
    raise exception 'This draft has already been confirmed' using errcode = 'P0001';
  end if;
  if v_d.expires_at <= v_now then
    raise exception 'This draft has expired -- ask the AI for a fresh one' using errcode = 'P0001';
  end if;

  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;

  if v_d.obligation_id is not null then
    select o.* into v_o from dpdp.obligation o where o.id = v_d.obligation_id and o.org_id = v_d.org_id;
    if v_o.id is null then
      raise exception 'Job not found' using errcode = 'P0002';
    end if;
    select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  end if;
  v_name := coalesce(v_name, 'a job');

  case v_d.verb
    when 'ASSIGN', 'ADD_PERSON' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can give a job to someone' using errcode = '42501';
      end if;
      v_target_email := lower(trim(coalesce(v_d.payload ->> 'email', '')));
      if position('@' in v_target_email) = 0 then
        raise exception 'ASSIGN needs payload.email' using errcode = '22023';
      end if;
      select ie.identity_id into v_target_identity
      from dpdp.identity_email ie
      where lower(ie.email) = v_target_email
      order by ie.is_primary desc
      limit 1;
      if v_target_identity is null then
        v_target_identity := replace(gen_random_uuid()::text, '-', '');
        insert into dpdp.identity (id, primary_email, created_at) values (v_target_identity, v_target_email, v_now);
        insert into dpdp.identity_email (id, identity_id, email, is_primary)
        values (replace(gen_random_uuid()::text, '-', ''), v_target_identity, v_target_email, true);
      end if;
      if not exists (select 1 from dpdp.membership m where m.identity_id = v_target_identity and m.org_id = v_d.org_id) then
        insert into dpdp.membership (id, identity_id, org_id, level, joined_via, created_at)
        values (replace(gen_random_uuid()::text, '-', ''), v_target_identity, v_d.org_id, 'staff', 'named_in_role', v_now);
      end if;
      update dpdp.obligation set assigned_person_id = v_target_identity where id = v_o.id;
      v_what := 'gave "' || v_name || '" to a person';

    when 'SET_DUE' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can change when a job is due' using errcode = '42501';
      end if;
      update dpdp.obligation set due_on = (v_d.payload ->> 'dueOn')::date where id = v_o.id;
      v_what := 'set "' || v_name || '" due on ' || (v_d.payload ->> 'dueOn');

    when 'NOTE' then
      v_what := 'added a note to "' || v_name || '"';
      v_detail := left(v_d.payload ->> 'text', 1000);

    when 'MARK_NA' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can mark a job as not applicable' using errcode = '42501';
      end if;
      update dpdp.obligation set state = 'not_applicable', na_reason = left(v_d.payload ->> 'reason', 1000) where id = v_o.id;
      v_what := 'marked "' || v_name || '" as not applicable';
      v_detail := left(v_d.payload ->> 'reason', 1000);

    when 'DRAFT' then
      v_what := 'drafted ' || coalesce(nullif(left(v_d.payload ->> 'docKind', 80), ''), 'a document')
        || case when v_d.obligation_id is not null then ' for "' || v_name || '"' else '' end;
      v_detail := left(v_d.payload ->> 'text', 1000);

    when 'MARK_DONE' then
      perform public.dpdp_mark_done(v_o.id);
      v_what := 'marked "' || v_name || '" done';

    when 'OWNER_CONFIRM' then
      perform public.dpdp_owner_confirm_setup(v_d.org_id);
      v_what := 'confirmed the list their CA set up';

    else
      raise exception 'A % draft cannot be confirmed here yet -- do it on your page. Nothing has changed.', v_d.verb using errcode = 'P0001';
  end case;

  update dpdp.ai_draft set confirmed_at = v_now, confirmed_by = v_m.identity_id where id = v_d.id;

  perform public.dpdp__append_event(
    v_d.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_draft_confirmed',
    'drafted by AI, confirmed by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' -- ' || v_what,
    v_detail
  );

  return jsonb_build_object('ok', true, 'verb', v_d.verb, 'obligationId', v_d.obligation_id);
end
$$;

-- dpdp__create_my_org_core: body from 0674_dpdp_sales_partner_lifecycle.sql
create or replace function public.dpdp__create_my_org_core(p_name text, p_product text, p_referral_code text default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  v_name text := trim(coalesce(p_name, ''));
  v_identity text;
  v_base text;
  v_slug text;
  v_n int := 1;
  v_org_id text;
  v_membership_id text;
  v_jobs int;
  v_existing record;
  v_ref dpdp.referral;
  v_block_reason text;
  v_event_id text;
begin
  if v_email = '' then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'An organisation name is required' using errcode = '22023';
  end if;
  if length(v_name) > 120 then
    raise exception 'The organisation name is too long (120 characters at most)' using errcode = '22023';
  end if;
  if p_product is null or p_product not in ('firm', 'institution') then
    raise exception 'product must be ''firm'' or ''institution''' using errcode = '22023';
  end if;

  v_identity := public.dpdp__find_or_create_identity(v_email);

  -- A double click, a refresh or a retry returns the organisation just made.
  select o.id, o.slug, m.id as membership_id into v_existing
  from dpdp.membership m join dpdp.organisation o on o.id = m.org_id
  where m.identity_id = v_identity and m.level = 'owner' and m.joined_via = 'created'
    and o.name = v_name and o.product = p_product and o.created_at > (clock_timestamp() at time zone 'UTC') - interval '10 minutes'
  order by o.created_at desc limit 1;
  if v_existing.id is not null then
    return jsonb_build_object('ok', true, 'orgId', v_existing.id, 'slug', v_existing.slug, 'membershipId', v_existing.membership_id, 'jobs', 0, 'existing', true);
  end if;

  if (select count(*) from dpdp.membership m join dpdp.organisation o on o.id = m.org_id
      where m.identity_id = v_identity and m.level = 'owner' and m.joined_via = 'created'
        and o.created_at > (clock_timestamp() at time zone 'UTC') - interval '1 day') >= 5 then
    raise exception 'That is enough new organisations for one day. Try again tomorrow.' using errcode = '22023';
  end if;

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

  v_membership_id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.membership (id, identity_id, org_id, level, joined_via)
  values (v_membership_id, v_identity, v_org_id, 'owner', 'created');
  -- can_sign is never set at join time (membership_no_sign_at_join): a deliberate, separate update.
  update dpdp.membership set can_sign = true where id = v_membership_id;

  perform public.dpdp__append_event(v_org_id, v_identity, 'An owner', 'organisation_created', 'Organisation "' || v_name || '" created');
  v_jobs := public.dpdp__instantiate_obligations(v_org_id, v_identity);

  -- §7: 30 free days from registration, not from any calendar boundary.
  insert into dpdp.subscription (org_id, trial_ends_at, state)
  values (v_org_id, (clock_timestamp() at time zone 'UTC') + interval '30 days', 'trial')
  on conflict (org_id) do nothing;

  -- Referral attribution (WO-016), ported from src/lib/services/dpdp-
  -- referral-service.ts's decideReferralConflict/recordReferralAttempt so
  -- the static app never has to call back into the Next.js path:
  --   self_referral  -- the code belongs to the very person who just
  --                     signed up (their own new org is, trivially, one of
  --                     their own active orgs).
  --   shared_advisor -- one of the referrer's own orgs already 'advises'
  --                     this brand-new org, which cannot happen for an org
  --                     that is seconds old -- kept anyway so the two paths
  --                     (this one and the legacy Next.js route) can never
  --                     disagree if that ever changes.
  -- A code that does not resolve to an active dpdp.referral row is ignored
  -- (typo, revoked code, or simply none given): silently, the org is still
  -- created, exactly as the legacy path's best-effort recordReferralAttempt
  -- swallows a bad code rather than failing the signup over it.
  if p_referral_code is not null and trim(p_referral_code) <> '' then
    select r.* into v_ref from dpdp.referral r where upper(r.code) = upper(trim(p_referral_code)) and r.state = 'active';
    if v_ref.identity_id is not null then
      if v_ref.identity_id = v_identity then
        v_block_reason := 'self_referral';
      elsif exists (
        select 1 from dpdp.relationship rel
        join dpdp.membership rm on rm.org_id = rel.from_org and rm.identity_id = v_ref.identity_id and rm.state = 'active'
        where rel.to_org = v_org_id and rel.kind = 'advises' and rel.ended_at is null
      ) then
        v_block_reason := 'shared_advisor';
      else
        v_block_reason := null;
      end if;
      v_event_id := replace(gen_random_uuid()::text, '-', '');
      insert into dpdp.referral_event (id, referral_id, referred_org_id, at, outcome, block_reason)
      values (v_event_id, v_ref.identity_id, v_org_id, (clock_timestamp() at time zone 'UTC'),
        case when v_block_reason is null then 'signed_up'::dpdp.referral_outcome else 'blocked'::dpdp.referral_outcome end, v_block_reason);
    end if;
  end if;

  return jsonb_build_object('ok', true, 'orgId', v_org_id, 'slug', v_slug, 'membershipId', v_membership_id, 'jobs', v_jobs, 'existing', false);
end
$function$;

commit;
