-- Rollback for 0764_dpdp_invite_pending_approval.sql (P07 DPDP, app 0.3.2).
-- Restores the three invite-code functions to the LIVE bodies (read 2026-12-24; they use
-- code_hash and dpdp.payout_dec), and the other functions to the bodies of 0609 (renamed by
-- 0734), 0660, 0720, 0735 and 0610. The live encryption objects are left in place.
-- It does not restore the app_runtime grants that 0768 removes: roll 0768 back with its own down file.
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

-- Step 1: restore the live bodies (no expiry, join makes an ACTIVE staff row).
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

-- Step 2: restore the live Monday-digest helper (no expiry handling).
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

-- Step 4b: restore the 0720 body of dpdp_ai_link_register (its people list has no state filter).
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
      into v_out from dpdp.membership m join dpdp.identity i on i.id = m.identity_id where m.org_id = v_org;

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

-- Step 4c: restore the 0735 body of dpdp_owner_pending_claims (its owner join has no state filter).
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
  left join dpdp.membership m on m.org_id = s.org_id and m.level = 'owner'
  left join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
  where s.state = 'awaiting_confirmation' and not dpdp.org_is_test(s.org_id)
$$;

-- Step 4d: restore the 0610 body of dpdp__ai_link_job_rows (its "by" column shows a
-- pending assignee's e-mail when hide-emails is off, because it has no state filter).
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
        when o.assigned_person_id = v_m.identity_id or not p_link.hide_emails then (select i.primary_email from dpdp.identity i where i.id = o.assigned_person_id)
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
