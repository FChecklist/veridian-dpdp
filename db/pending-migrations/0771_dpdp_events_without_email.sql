-- Migration 0771 (P07 DPDP). Apply AFTER 0770.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- What it does: nineteen functions stop writing e-mail addresses into NEW History rows (finding F-2). History is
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

-- dpdp_mark_done: body from 0604_dpdp_wo011_step2_browser_rpc.sql
create or replace function public.dpdp_mark_done(p_obligation_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_email text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_dep_state text;
  v_name text;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_o.assigned_person_id is distinct from v_identity and v_m.level <> 'owner' then
    raise exception 'Not your job' using errcode = '42501';
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      raise exception 'Waiting — the step before this one isn''t done yet' using errcode = 'P0001';
    end if;
  end if;

  update dpdp.obligation
  set state = 'closed', progress_done = progress_total, closed_at = (clock_timestamp() at time zone 'UTC'), closed_by = v_identity
  where id = v_o.id;

  select i.primary_email into v_email from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_accepted', 'Said Yes to "' || coalesce(v_name, 'a job') || '"');
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_mark_not_applicable: body from 0666_dpdp_page_job_controls.sql
create or replace function public.dpdp_mark_not_applicable(p_obligation_id text, p_reason text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_reason text := nullif(btrim(coalesce(p_reason, ''), E' \t\r\n'), '');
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
  if v_o.assigned_person_id is distinct from v_identity and v_m.level <> 'owner' then
    raise exception 'Not your job' using errcode = '42501';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if length(v_reason) > 1000 then
    raise exception 'A reason can be 1000 characters at most' using errcode = '22023';
  end if;

  update dpdp.obligation
  set state = 'not_applicable', na_reason = coalesce(v_reason, 'Marked ‘doesn’t apply’')
  where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_not_my_job', 'Marked "' || coalesce(v_name, 'a job') || '" as not applicable', v_reason);
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_set_due_date: body from 0666_dpdp_page_job_controls.sql
create or replace function public.dpdp_set_due_date(p_obligation_id text, p_due_on date)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_name text;
  v_today date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  v_identity := public.dpdp__caller_identity_id();
  -- for update: the state checked below is the state written over; a Yes recorded a moment earlier waits, then is seen.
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
  if p_due_on is null then
    raise exception 'A date is required' using errcode = '22023';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if v_o.state = 'not_applicable' then
    raise exception 'Doesn''t apply' using errcode = 'P0001';
  end if;
  if p_due_on < v_today - 30 or p_due_on > v_today + 400 then
    raise exception 'Pick a date from % to %', to_char(v_today - 30, 'YYYY-MM-DD'), to_char(v_today + 400, 'YYYY-MM-DD') using errcode = '22023';
  end if;

  update dpdp.obligation set due_on = p_due_on where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(
    v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_due_changed',
    'Set "' || coalesce(v_name, 'a job') || '" due on ' || to_char(p_due_on, 'YYYY-MM-DD'),
    'It was due on ' || coalesce(to_char(v_o.due_on, 'YYYY-MM-DD'), 'no date')
  );
  return jsonb_build_object('ok', true, 'dueOn', to_char(p_due_on, 'YYYY-MM-DD'));
end
$$;

-- dpdp_add_note: body from 0666_dpdp_page_job_controls.sql
create or replace function public.dpdp_add_note(p_obligation_id text, p_text text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_text text := btrim(coalesce(p_text, ''), E' \t\r\n');
  v_name text;
  v_kind text;
  v_sees boolean;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  -- The page's own visibility rule (dpdp__ai_link_job_rows / dpdp_my_page): owner, coordinator, Grievance Officer and CA see the whole
  -- organisation; a staff member or parent sees the jobs given to them and the group jobs they are in. Anything else is "not found".
  v_kind := public.dpdp__viewer_kind(v_m.id);
  -- coalesce: an unassigned job has a null assigned_person_id, and `false or null or false` is null, which `if not` would treat as "no refusal".
  v_sees := coalesce(v_kind not in ('staff', 'parent'), false)
    or coalesce(v_o.assigned_person_id = v_identity, false)
    or coalesce(v_o.assigned_staff_group_id is not null and exists (
      select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
    ), false);
  if not v_sees then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_text = '' then
    raise exception 'A note needs some words' using errcode = '22023';
  end if;
  if length(v_text) > 1000 then
    raise exception 'A note can be 1000 characters at most' using errcode = '22023';
  end if;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_note_added', 'Added a note to "' || coalesce(v_name, 'a job') || '"', v_text);
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_create_ai_link: body from 0607_dpdp_wo012_ai_link.sql
create or replace function public.dpdp_create_ai_link(p_org_id text default null, p_ttl_hours integer default 168)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
  v_token text;
  v_hash text;
  v_ttl integer;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_expires timestamp;
  v_id text;
  v_revoked integer;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;

  v_ttl := least(greatest(coalesce(p_ttl_hours, 168), 1), 720);
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
  v_expires := v_now + make_interval(hours => v_ttl);
  v_id := replace(gen_random_uuid()::text, '-', '');

  update dpdp.ai_link
  set revoked_at = v_now
  where membership_id = v_m.id and revoked_at is null and expires_at > v_now;
  get diagnostics v_revoked = row_count;

  insert into dpdp.ai_link (id, org_id, identity_id, membership_id, token, token_hash, created_at, expires_at, read_count)
  values (v_id, v_m.org_id, v_m.identity_id, v_m.id, null, v_hash, v_now, v_expires, 0);

  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(
    v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_link_created', 'Made an AI link',
    'Read-only, expires ' || to_char(v_expires, 'YYYY-MM-DD HH24:MI') || ' UTC'
  );

  return jsonb_build_object(
    'linkId', v_id,
    'token', v_token,
    'expiresAt', to_char(v_expires, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'revokedPrevious', v_revoked
  );
end
$$;

-- dpdp_revoke_ai_link: body from 0607_dpdp_wo012_ai_link.sql
create or replace function public.dpdp_revoke_ai_link(p_link_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select l.* into v_l from dpdp.ai_link l where l.id = p_link_id;
  if v_l.id is null then
    raise exception 'Link not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_l.org_id);
  if v_m.id is null
     or (v_m.id is distinct from v_l.membership_id and v_m.identity_id is distinct from v_l.identity_id and v_m.level <> 'owner') then
    raise exception 'Not your link' using errcode = '42501';
  end if;
  if v_l.revoked_at is null then
    update dpdp.ai_link set revoked_at = v_now where id = v_l.id;
    select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
    perform public.dpdp__append_event(v_l.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_link_revoked', 'Revoked an AI link');
  end if;
  return jsonb_build_object('ok', true);
end
$$;

-- dpdp_ai_link_create: body from 0720_dpdp_ai_link_hide_emails_default.sql
create or replace function public.dpdp_ai_link_create(
  p_level integer default 0, p_hide_emails boolean default true, p_days integer default 7, p_label text default null, p_org_id text default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_email text;
  v_token text;
  v_hash text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_expires timestamp;
  v_id text;
  v_level integer := coalesce(p_level, 0);
  v_days integer := coalesce(p_days, 7);
  v_label text := nullif(left(trim(coalesce(p_label, '')), 80), '');
  v_warning jsonb;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_level not in (0, 1) then
    raise exception 'level must be 0 (read, analyse, report) or 1 (small edits, directly). Anything with legal weight is always a draft.' using errcode = '22023';
  end if;
  if v_days not in (1, 7, 30) then
    raise exception 'The link can last 1, 7 or 30 days' using errcode = '22023';
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(sha256(convert_to(v_token, 'UTF8')), 'hex');
  v_expires := v_now + make_interval(days => v_days);
  v_id := replace(gen_random_uuid()::text, '-', '');

  insert into dpdp.ai_link (
    id, org_id, identity_id, membership_id, token, token_hash, created_at, expires_at, read_count,
    authority_level, hide_emails, created_by_membership_id, label, call_count
  ) values (
    v_id, v_m.org_id, v_m.identity_id, v_m.id, null, v_hash, v_now, v_expires, 0,
    v_level, coalesce(p_hide_emails, true), v_m.id, v_label, 0
  );

  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(
    v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_link_created', 'Made an AI work link',
    'Level ' || v_level || case when v_level = 1 then ' (small edits, directly)' else ' (read, analyse, report)' end
      || case when coalesce(p_hide_emails, true) then ', other people''s emails hidden' else '' end
      || ', expires ' || to_char(v_expires, 'YYYY-MM-DD HH24:MI') || ' UTC'
      || case when v_label is not null then ', "' || v_label || '"' else '' end
  );

  v_warning := public.dpdp__ai_link_warning_for(v_m.id);
  return jsonb_build_object(
    'linkId', v_id,
    'token', v_token,
    'level', v_level,
    'hideEmails', coalesce(p_hide_emails, true),
    'label', v_label,
    'expiresAt', to_char(v_expires, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'jobs', v_warning -> 'jobs',
    'people', v_warning -> 'people'
  );
end
$$;

-- dpdp_ai_link_action: body from 0664_dpdp_email_ai_link_hardening.sql
CREATE OR REPLACE FUNCTION public.dpdp_ai_link_action(p_token text, p_verb text, p_job_id text, p_value jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_verb text := upper(trim(coalesce(p_verb, '')));
  v_value jsonb := coalesce(p_value, '{}'::jsonb);
  v_row dpdp.ai_job_row;
  v_o dpdp.obligation;
  v_name text;
  v_target_email text;
  v_target_identity text;
  v_prev_email text;
  v_previous jsonb;
  v_what text;
  v_detail text;
  v_undo text;
  v_undo_hash text;
  v_id text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_l := public.dpdp__ai_link_for_token(p_token);

  if v_verb = any(public.dpdp__ai_level2_verbs()) then
    raise exception '% has legal weight -- an AI link can never do it directly, at any level. POST /drafts instead: the person confirms it in their own browser.', v_verb
      using errcode = '42501';
  end if;
  if v_verb <> all(public.dpdp__ai_level1_verbs()) then
    raise exception '"%" is not an action. Level 1 actions are NOTE, SET_DUE, ASSIGN and MARK_NA.', coalesce(p_verb, '') using errcode = '22023';
  end if;
  if v_l.authority_level <> 1 then
    raise exception 'This link is read-only (Level 0). Ask the person to make a Level 1 link, or send a draft (POST /drafts) for them to confirm.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_value) <> 'object' then
    raise exception 'value must be a JSON object' using errcode = '22023';
  end if;
  if length(v_value::text) > 4000 then
    raise exception 'value is too long (4000 characters at most)' using errcode = '22023';
  end if;

  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;

  if p_job_id is null then
    raise exception 'job_id is required -- use an id from GET /jobs' using errcode = '22023';
  end if;
  select r.* into v_row from public.dpdp__ai_link_job_rows(v_l) r where r.id = p_job_id;
  if v_row.id is null then
    raise exception 'That job does not exist, or is not one this link can see' using errcode = '22023';
  end if;
  select o.* into v_o from dpdp.obligation o where o.id = v_row.id;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  v_name := coalesce(v_name, 'a job');

  case v_verb
    when 'NOTE' then
      if trim(coalesce(v_value ->> 'text', '')) = '' then
        raise exception 'NOTE needs value.text' using errcode = '22023';
      end if;
      if length(v_value ->> 'text') > 1000 then
        raise exception 'NOTE text is too long (1000 characters at most)' using errcode = '22023';
      end if;
      v_previous := '{}'::jsonb;
      v_what := 'added a note to "' || v_name || '"';
      v_detail := left(v_value ->> 'text', 1000);

    when 'SET_DUE' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can change when a job is due' using errcode = '42501';
      end if;
      if coalesce(v_value ->> 'dueOn', '') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'SET_DUE needs value.dueOn as a date, YYYY-MM-DD' using errcode = '22023';
      end if;
      begin
        perform (v_value ->> 'dueOn')::date;
      exception when others then
        raise exception 'SET_DUE needs value.dueOn as a real date, YYYY-MM-DD' using errcode = '22023';
      end;
      -- 0664: a link that the Monday email carried (label 'Monday email') was never chosen by the person, so it gets tighter limits.
      if v_l.label = 'Monday email'
         and ((v_value ->> 'dueOn')::date < (v_now::date - 30) or (v_value ->> 'dueOn')::date > (v_now::date + 400)) then
        raise exception 'A link sent by email can only move a due date to between 30 days ago and 400 days ahead. Send a draft (POST /drafts) for anything else.' using errcode = '22023';
      end if;
      if v_o.state in ('closed', 'submitted', 'not_applicable') then
        raise exception 'That job is already % -- its due date cannot change', replace(v_o.state, '_', ' ') using errcode = 'P0001';
      end if;
      v_previous := jsonb_build_object('dueOn', to_char(v_o.due_on, 'YYYY-MM-DD'));
      update dpdp.obligation set due_on = (v_value ->> 'dueOn')::date where id = v_o.id;
      v_what := 'set "' || v_name || '" due on ' || (v_value ->> 'dueOn') || ' (was ' || to_char(v_o.due_on, 'YYYY-MM-DD') || ')';

    when 'ASSIGN' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can give a job to someone' using errcode = '42501';
      end if;
      if v_o.assigned_staff_group_id is not null then
        raise exception 'That job belongs to a group -- it cannot be given to one person from an AI link' using errcode = '22023';
      end if;
      if v_o.state in ('closed', 'submitted') then
        raise exception 'That job is already done -- it cannot be given to someone else' using errcode = 'P0001';
      end if;
      if v_o.state = 'not_applicable' then
        raise exception 'That job is marked not applicable -- it cannot be given to someone' using errcode = 'P0001';
      end if;
      v_target_email := lower(trim(coalesce(v_value ->> 'email', '')));
      if position('@' in v_target_email) = 0 then
        raise exception 'ASSIGN needs value.email -- the email of an existing member of this organisation' using errcode = '22023';
      end if;
      select m2.identity_id into v_target_identity
      from dpdp.membership m2
      join dpdp.identity_email ie on ie.identity_id = m2.identity_id
      where m2.org_id = v_m.org_id and m2.state = 'active' and lower(ie.email) = v_target_email
      order by ie.is_primary desc
      limit 1;
      if v_target_identity is null then
        raise exception '% is not a member of this organisation. An AI link can only give a job to an existing member -- to add someone, POST /drafts with ADD_PERSON for the owner to confirm.', v_target_email
          using errcode = '22023';
      end if;
      select i.primary_email into v_prev_email from dpdp.identity i where i.id = v_o.assigned_person_id;
      v_previous := jsonb_build_object('assignedPersonId', v_o.assigned_person_id, 'assignedEmail', v_prev_email, 'state', v_o.state);
      update dpdp.obligation set assigned_person_id = v_target_identity, state = 'open' where id = v_o.id;
      v_what := 'gave "' || v_name || '" to ' || v_target_email || case when v_prev_email is not null then ' (was ' || v_prev_email || ')' else '' end;

    when 'MARK_NA' then
      if v_o.assigned_person_id is distinct from v_m.identity_id and v_m.level <> 'owner' then
        raise exception 'Not your job -- only the owner or the person it is assigned to can mark it not applicable' using errcode = '42501';
      end if;
      if trim(coalesce(v_value ->> 'reason', '')) = '' then
        raise exception 'Marking something not applicable needs a written reason.' using errcode = '22023';
      end if;
      if length(v_value ->> 'reason') > 1000 then
        raise exception 'MARK_NA reason is too long (1000 characters at most)' using errcode = '22023';
      end if;
      -- 0664: same reason. A job required by today's law leaves the escalation ladder only when the person confirms it.
      if v_l.label = 'Monday email' and v_row."requiredToday" then
        raise exception 'This job is required by today''s law, so marking it not applicable needs the person''s own confirmation. A link sent by email can only draft it: POST /drafts with MARK_NA.' using errcode = '42501';
      end if;
      if v_o.state = 'not_applicable' then
        raise exception 'That job is already marked not applicable' using errcode = 'P0001';
      end if;
      v_previous := jsonb_build_object('state', v_o.state, 'naReason', v_o.na_reason);
      update dpdp.obligation set state = 'not_applicable', na_reason = left(trim(v_value ->> 'reason'), 1000) where id = v_o.id;
      v_what := 'marked "' || v_name || '" as not applicable';
      v_detail := left(trim(v_value ->> 'reason'), 1000);

    else
      raise exception 'Unknown verb' using errcode = '22023';
  end case;

  v_undo := encode(extensions.gen_random_bytes(32), 'hex');
  v_undo_hash := encode(sha256(convert_to(v_undo, 'UTF8')), 'hex');
  v_id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.ai_action (id, link_id, membership_id, org_id, verb, obligation_id, value, previous, applied_at, undoable_until, undo_token_hash)
  values (v_id, v_l.id, v_m.id, v_m.org_id, v_verb, v_o.id, v_value, v_previous, v_now, v_now + interval '24 hours', v_undo_hash);

  perform public.dpdp__append_event(
    v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_action_applied',
    'by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' via AI assistant -- ' || case when v_verb = 'ASSIGN' then 'gave "' || v_name || '" to a person' else v_what end,
    v_detail
  );

  return jsonb_build_object(
    'actionId', v_id,
    'verb', v_verb,
    'jobId', v_o.id,
    'appliedAt', to_char(v_now, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoableUntil', to_char(v_now + interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoToken', v_undo,
    'recorded', 'by ' || v_email || ' via AI assistant -- ' || v_what
  );
end
$function$;

-- dpdp_ai_action_undo: body from 0610_dpdp_wo013_ai_work_link.sql
create or replace function public.dpdp_ai_action_undo(p_action_id text, p_undo_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_a dpdp.ai_action;
  v_m dpdp.membership;
  v_email text;
  v_name text;
  v_what text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select a.* into v_a from dpdp.ai_action a where a.id = p_action_id;
  if v_a.id is null
     or v_a.undo_token_hash is null
     or v_a.undo_token_hash <> encode(sha256(convert_to(left(coalesce(p_undo_token, ''), 256), 'UTF8')), 'hex') then
    raise exception 'This undo link is not valid' using errcode = '42501';
  end if;
  v_m := public.dpdp__caller_membership(v_a.org_id);
  if v_m.id is null or (v_m.id <> v_a.membership_id and v_m.level <> 'owner') then
    raise exception 'Only the person whose AI assistant made this change (or the owner) can undo it' using errcode = '42501';
  end if;
  if v_a.undone_at is not null then
    raise exception 'This change was already undone' using errcode = 'P0001';
  end if;
  if v_a.undoable_until <= v_now then
    raise exception 'This change can no longer be undone -- the 24 hours have passed' using errcode = 'P0001';
  end if;

  select t.name into v_name
  from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.id = v_a.obligation_id;
  v_name := coalesce(v_name, 'a job');

  case v_a.verb
    when 'NOTE' then
      v_what := 'withdrew the note on "' || v_name || '"';
    when 'SET_DUE' then
      update dpdp.obligation set due_on = (v_a.previous ->> 'dueOn')::date where id = v_a.obligation_id;
      v_what := 'put "' || v_name || '" back to due on ' || (v_a.previous ->> 'dueOn');
    when 'ASSIGN' then
      update dpdp.obligation
      set assigned_person_id = nullif(v_a.previous ->> 'assignedPersonId', ''), state = coalesce(v_a.previous ->> 'state', state)
      where id = v_a.obligation_id;
      v_what := 'gave "' || v_name || '" back to ' || coalesce(v_a.previous ->> 'assignedEmail', 'nobody');
    when 'MARK_NA' then
      update dpdp.obligation
      set state = coalesce(v_a.previous ->> 'state', 'open'), na_reason = nullif(v_a.previous ->> 'naReason', '')
      where id = v_a.obligation_id;
      v_what := 'un-marked "' || v_name || '" (it applies again)';
    else
      raise exception 'Unknown verb' using errcode = '22023';
  end case;

  update dpdp.ai_action set undone_at = v_now where id = v_a.id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(
    v_a.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_action_undone',
    'by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' -- undid an AI assistant change: ' || case when v_a.verb = 'ASSIGN' then 'gave "' || v_name || '" back' else v_what end
  );
  return jsonb_build_object('ok', true, 'verb', v_a.verb, 'jobId', v_a.obligation_id);
end
$$;

-- dpdp_answer_group: body from 0609_dpdp_wo011_step5_rpc.sql
create or replace function public.dpdp_answer_group(p_obligation_id text, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_dep_state text;
  v_name text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_answered int;
  v_all boolean;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if p_answer is null or p_answer not in ('done', 'never_had_any', 'cannot') then
    raise exception 'That is not an answer this job can record.' using errcode = '22023';
  end if;
  if v_o.assigned_staff_group_id is null then
    raise exception 'This job isn''t assigned to a group' using errcode = 'P0001';
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      raise exception 'Waiting — the step before this one isn''t done yet' using errcode = 'P0001';
    end if;
  end if;
  if not exists (
    select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
  ) then
    raise exception 'You aren''t a member of the group this job is assigned to' using errcode = '42501';
  end if;

  insert into dpdp.obligation_group_answer (id, obligation_id, membership_id, answer, answered_at)
  values (replace(gen_random_uuid()::text, '-', ''), v_o.id, v_m.id, p_answer::dpdp.group_answer, v_now)
  on conflict (obligation_id, membership_id) do update set answer = excluded.answer, answered_at = excluded.answered_at;

  select count(*)::int into v_answered from dpdp.obligation_group_answer ga where ga.obligation_id = v_o.id;
  v_all := v_answered >= v_o.progress_total;
  update dpdp.obligation
  set progress_done = v_answered,
      state = case when v_all then 'closed' else state end,
      closed_at = case when v_all then v_now else closed_at end,
      closed_by = case when v_all then v_identity else closed_by end
  where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end,
    case when p_answer = 'cannot' then 'task_answer_refused' else 'task_answered' end,
    case when v_m.level = 'owner' then 'An owner' else 'A member' end || ' answered "' || case p_answer when 'done' then 'Done' when 'never_had_any' then 'Doesn''t apply to me' else 'I can''t' end
      || '" for "' || coalesce(v_name, 'a job') || '" (' || v_answered || ' of ' || v_o.progress_total || ')');
  return jsonb_build_object('ok', true, 'answered', v_answered, 'total', v_o.progress_total, 'closed', v_all);
end
$$;

-- dpdp.apply_email_action: body from 0606_dpdp_wo011_step4_timer.sql
create or replace function dpdp.apply_email_action(p_token text, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t dpdp.email_action_token;
  v_m dpdp.membership;
  v_o dpdp.obligation;
  v_email text;
  v_label text;
  v_name text;
  v_dep_state text;
  v_now timestamptz := now();
  v_answered int;
  v_all boolean;
begin
  if p_answer is null or p_answer not in ('done', 'cannot', 'never_had_any') then
    return jsonb_build_object('ok', false, 'reason', 'That is not an answer this link can record.');
  end if;
  select t.* into v_t from dpdp.email_action_token t where t.token_hash = dpdp.email_token_hash(p_token);
  if v_t.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid.');
  end if;
  select m.* into v_m from dpdp.membership m where m.id = v_t.membership_id;
  select o.* into v_o from dpdp.obligation o where o.id = v_t.obligation_id;
  if v_m.id is null or v_o.id is null or v_m.org_id <> v_o.org_id then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid.');
  end if;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_t.identity_id;
  v_label := 'A person on a link';
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;

  if v_t.used_at is not null then
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'task_answer_refused',
      'A spent email link was pressed again', 'job ' || v_o.id || ', answer ' || v_t.action);
    return jsonb_build_object('ok', false, 'reason', 'This link has already been used. Nothing has changed.');
  end if;
  if v_t.expires_at < v_now then
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'task_answer_refused',
      'An expired email link was pressed', 'job ' || v_o.id || ', answer ' || v_t.action);
    return jsonb_build_object('ok', false, 'reason', 'This link has expired. Ask for a new one.');
  end if;
  if v_m.state <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'This link no longer works — you are not an active member of this organisation.');
  end if;
  if v_t.action <> p_answer then
    return jsonb_build_object('ok', false, 'reason', 'This link does not match that answer.');
  end if;
  if v_o.state in ('closed', 'submitted', 'not_applicable') then
    update dpdp.email_action_token set used_at = v_now where id = v_t.id;
    return jsonb_build_object('ok', false, 'reason', 'This job is already marked done. Nothing has changed.');
  end if;
  if v_o.assigned_staff_group_id is not null then
    if not exists (
      select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
    ) then
      return jsonb_build_object('ok', false, 'reason', 'You aren''t a member of the group this job is assigned to');
    end if;
  else
    if p_answer = 'never_had_any' then
      return jsonb_build_object('ok', false, 'reason', 'That answer is only for group jobs.');
    end if;
    if v_o.assigned_person_id is distinct from v_m.identity_id and v_m.level <> 'owner' then
      return jsonb_build_object('ok', false, 'reason', 'Not your job');
    end if;
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      return jsonb_build_object('ok', false, 'reason', 'Waiting — the step before this one isn''t done yet');
    end if;
  end if;

  -- Every check passed: spend the token, then write exactly what the
  -- in-app path writes.
  update dpdp.email_action_token set used_at = v_now where id = v_t.id;

  if v_o.assigned_staff_group_id is not null then
    insert into dpdp.obligation_group_answer (id, obligation_id, membership_id, answer, answered_at)
    values (replace(gen_random_uuid()::text, '-', ''), v_o.id, v_m.id, p_answer::dpdp.group_answer, (v_now at time zone 'UTC'))
    on conflict (obligation_id, membership_id) do update set answer = excluded.answer, answered_at = excluded.answered_at;
    select count(*)::int into v_answered from dpdp.obligation_group_answer ga where ga.obligation_id = v_o.id;
    v_all := v_answered >= v_o.progress_total;
    update dpdp.obligation
    set progress_done = v_answered,
        state = case when v_all then 'closed' else state end,
        closed_at = case when v_all then (v_now at time zone 'UTC') else closed_at end,
        closed_by = case when v_all then v_t.identity_id else closed_by end
    where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label,
      case when p_answer = 'cannot' then 'task_answer_refused' else 'task_answered' end,
      v_label || ' answered "' || case p_answer when 'done' then 'Done' when 'never_had_any' then 'Doesn''t apply to me' else 'I can''t' end
        || '" for "' || coalesce(v_name, 'a job') || '" (' || v_answered || ' of ' || v_o.progress_total || ')');
  elsif p_answer = 'done' then
    update dpdp.obligation
    set state = 'closed', progress_done = progress_total, closed_at = (v_now at time zone 'UTC'), closed_by = v_t.identity_id
    where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'obligation_accepted',
      'Said Yes to "' || coalesce(v_name, 'a job') || '"');
  else
    update dpdp.obligation set state = 'stuck' where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'obligation_stuck',
      'Said they are stuck', 'Pressed "I can''t" on the Monday email for "' || coalesce(v_name, 'a job') || '"');
  end if;

  return jsonb_build_object('ok', true, 'obligationId', v_o.id, 'answer', p_answer, 'what', v_name);
end
$$;

-- unsubscribe: body from 0606_dpdp_wo011_step4_timer.sql
create or replace function dpdp.unsubscribe(p_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_es dpdp.email_send;
  v_email text;
begin
  select es.* into v_es from dpdp.email_send es where es.list_unsubscribe_token_hash = dpdp.email_token_hash(p_token);
  if v_es.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid.');
  end if;
  insert into dpdp.email_preference (membership_id, unsubscribed_at, statutory_only, updated_at)
  values (v_es.membership_id, now(), true, now())
  on conflict (membership_id) do update
    set unsubscribed_at = coalesce(dpdp.email_preference.unsubscribed_at, excluded.unsubscribed_at),
        statutory_only = true,
        updated_at = now();
  select i.primary_email into v_email from dpdp.identity i where i.id = v_es.identity_id;
  perform public.dpdp__append_event(v_es.org_id, v_es.identity_id, 'A person on a link', 'membership_email_unsubscribed', 'A person' || ' stopped the weekly email (statutory notices continue)');
  return jsonb_build_object('ok', true, 'email', v_es.to_email);
end
$$;

commit;
