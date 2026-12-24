-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
-- Migration 0778 (plan steps DPDP-040, DPDP-041, DPDP-042). Apply AFTER 0777.
-- Status: NOT APPLIED. DRAFT: the owner has NOT approved the public page wording (DPDP-045).
--
-- Purpose: publish / unpublish a client's public page (flag: dpdp.public_page.is_live, false unless published),
-- and the one read a visitor with no sign-in may make: dpdp_public_page(slug).
-- OWNER GATE (DPDP-045), enforced here: dpdp.public_page_switch is OFF when this file is applied, and only the platform
-- owner can turn it on (dpdp_set_public_pages). While it is off, publish is refused and the public read returns nothing.
-- The first publish for each real client still needs the owner's yes; no screen calls publish.
-- PINNED: publish records the policy version, officer row and name it saw. Later saves stay private until published again.
-- The public read returns only a published client, and only: organisation name, policy text with its version
-- and date, and the officer's name, e-mail and designation. No id, phone, address, member or History field.
--
-- Rollback: db/pending-migrations/down/0778_dpdp_public_page.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

-- One row, off. No role but the table owner may touch it directly.
create table if not exists dpdp.public_page_switch (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default false
);
insert into dpdp.public_page_switch (id, enabled) values (1, false) on conflict (id) do nothing;
alter table dpdp.public_page_switch enable row level security;
revoke all on table dpdp.public_page_switch from public, anon, authenticated, service_role, app_runtime;

-- What was published. A row with no pins (for example one written before this file) is never served.
alter table dpdp.public_page add column if not exists notice_version_id text;
alter table dpdp.public_page add column if not exists officer_id text;
alter table dpdp.public_page add column if not exists published_name text;

create or replace function public.dpdp_set_public_pages(p_on boolean)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if not public.dpdp__is_platform_admin() then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  update dpdp.public_page_switch set enabled = coalesce(p_on, false) where id = 1;
  return jsonb_build_object('ok', true, 'enabled', coalesce(p_on, false));
end
$$;
revoke all on function public.dpdp_set_public_pages(boolean) from public, anon;
grant execute on function public.dpdp_set_public_pages(boolean) to authenticated;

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

create or replace function public.dpdp_unpublish_page(p_org_id text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
begin
  -- Taking a page DOWN must work even when payment is due, so this uses the door that does not refuse a locked account.
  v_m := public.dpdp__caller_membership_open(p_org_id);
  if p_org_id is null or v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can change this' using errcode = '42501';
  end if;
  update dpdp.public_page set is_live = false where org_id = v_m.org_id and is_live;
  if found then
    perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'Owner' else 'CA firm' end,
      'public_page_unpublished', 'Took the public page down');
  end if;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.dpdp_unpublish_page(text) from public, anon;
grant execute on function public.dpdp_unpublish_page(text) to authenticated, app_runtime;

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
    and not exists (select 1 from dpdp.org_offboarding x where x.org_id = p.org_id)
$$;
revoke all on function public.dpdp_public_page(text) from public;
grant execute on function public.dpdp_public_page(text) to anon, authenticated;

commit;
