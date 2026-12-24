-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-004   Date: 2026-12-24
-- Migration 0790 (plan step DPDP-045). Apply AFTER 0778. Status: NOT APPLIED.
--
-- Purpose: the platform owner's yes for EACH client before its public page can be shown. It is needed IN ADDITION to the
-- global switch of 0778, both to publish and for the read a visitor makes with no sign-in. Applying this file approves
-- nobody and turns no switch on. Taking the yes away hides the page and unpublishes it, so a later yes does not bring
-- an old page back by itself: the client publishes again.
-- History rows carry no name and no e-mail address.
-- WARNING: 0778 run again after this file would replace the two guarded functions. If 0778 is re-run, run this again.
--
-- Rollback: db/pending-migrations/down/0790_dpdp_public_page_approval.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

-- A row means approved. No role but the table owner may touch it directly.
create table if not exists dpdp.public_page_approval (
  org_id text primary key references dpdp.organisation (id) on delete cascade,
  approved_at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
alter table dpdp.public_page_approval enable row level security;
revoke all on table dpdp.public_page_approval from public, anon, authenticated, service_role, app_runtime;

create or replace function public.dpdp_set_public_page_approval(p_org_id text, p_approved boolean)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_on boolean := coalesce(p_approved, false);
  v_changed boolean;
begin
  if not public.dpdp__is_platform_admin() then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  -- Same row lock as publish.
  perform 1 from dpdp.organisation o where o.id = p_org_id for update;
  if not found then
    raise exception 'Organisation not found' using errcode = '22023';
  end if;
  if v_on then
    insert into dpdp.public_page_approval (org_id) values (p_org_id) on conflict (org_id) do nothing;
    v_changed := found;
  else
    delete from dpdp.public_page_approval where org_id = p_org_id;
    v_changed := found;
    update dpdp.public_page set is_live = false where org_id = p_org_id and is_live;
  end if;
  if v_changed then
    perform public.dpdp__append_event(p_org_id, null, 'Platform owner',
      case when v_on then 'public_page_approved' else 'public_page_approval_revoked' end,
      case when v_on then 'Approved the public page' else 'Withdrew the approval of the public page' end);
  end if;
  return jsonb_build_object('ok', true, 'approved', v_on);
end
$$;
revoke all on function public.dpdp_set_public_page_approval(text, boolean) from public, anon;
grant execute on function public.dpdp_set_public_page_approval(text, boolean) to authenticated;

-- For the screen: may this organisation publish? Same people as publish.
create or replace function public.dpdp_page_approval_state(p_org_id text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.page_editor(p_org_id);
  return jsonb_build_object('approved', exists (select 1 from dpdp.public_page_approval a where a.org_id = v_m.org_id));
end
$$;
revoke all on function public.dpdp_page_approval_state(text) from public, anon;
grant execute on function public.dpdp_page_approval_state(text) to authenticated, app_runtime;

-- 0778's publish, plus the approval check.
create or replace function public.dpdp_publish_page(p_org_id text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_slug text;
  v_name text;
  v_notice dpdp.notice_version;
  v_officer text;
begin
  v_m := dpdp.page_editor(p_org_id);
  if not exists (select 1 from dpdp.public_page_switch s where s.enabled) then
    raise exception 'Public pages are not switched on yet' using errcode = '42501';
  end if;
  -- DPDP-045: the platform owner's yes for THIS organisation. Locked so a revoke cannot slip in during a publish.
  perform 1 from dpdp.public_page_approval a where a.org_id = v_m.org_id for share;
  if not found then
    raise exception 'This public page is waiting for approval' using errcode = '42501';
  end if;
  -- Same lock as the two save functions, so what is pinned is one consistent moment.
  select o.slug, o.name into v_slug, v_name from dpdp.organisation o where o.id = v_m.org_id for update;
  select * into v_notice from dpdp.notice_version n where n.org_id = v_m.org_id and n.doc_kind = 'dpdp_policy'
    order by n.version::int desc limit 1;
  if v_notice.id is null then
    raise exception 'Save the policy text before publishing' using errcode = '22023';
  end if;
  select g.id into v_officer from dpdp.grievance_officer g where g.org_id = v_m.org_id and g.superseded_at is null
    order by g.published_since desc limit 1;
  if v_officer is null then
    raise exception 'Save the Grievance Officer before publishing' using errcode = '22023';
  end if;
  insert into dpdp.public_page (org_id, slug, is_live, last_generated_at, notice_version_id, officer_id, published_name)
  values (v_m.org_id, v_slug, true, clock_timestamp() at time zone 'UTC', v_notice.id, v_officer, v_name)
  on conflict (org_id) do update set is_live = true, last_generated_at = excluded.last_generated_at,
    notice_version_id = excluded.notice_version_id, officer_id = excluded.officer_id, published_name = excluded.published_name;
  select p.slug into v_slug from dpdp.public_page p where p.org_id = v_m.org_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'Owner' else 'CA firm' end,
    'public_page_published', 'Published the public page with policy version ' || v_notice.version);
  return jsonb_build_object('ok', true, 'slug', v_slug, 'version', v_notice.version::int);
end
$$;
revoke all on function public.dpdp_publish_page(text) from public, anon;
grant execute on function public.dpdp_publish_page(text) to authenticated, app_runtime;

-- No credential. Returns null while the switch is off, and for every slug that is not live (unknown, unpublished
-- or offboarded alike). Serves only the rows pinned at publish time.
create or replace function public.dpdp_public_page(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', p.published_name,
    'policy', jsonb_build_object('text', n.body_text, 'version', n.version::int, 'savedOn', n.released_on),
    'officer', jsonb_build_object('name', g.person_name, 'email', g.email, 'designation', g.designation))
  from dpdp.public_page p
  join dpdp.notice_version n on n.id = p.notice_version_id and n.org_id = p.org_id
  join dpdp.grievance_officer g on g.id = p.officer_id and g.org_id = p.org_id
  where p.slug = p_slug and p.is_live
    and exists (select 1 from dpdp.public_page_switch s where s.enabled)
    and exists (select 1 from dpdp.public_page_approval a where a.org_id = p.org_id)
    and not exists (select 1 from dpdp.org_offboarding x where x.org_id = p.org_id)
$$;
revoke all on function public.dpdp_public_page(text) from public;
grant execute on function public.dpdp_public_page(text) to anon, authenticated;

commit;
