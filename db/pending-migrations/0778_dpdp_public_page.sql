-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-001   Date: 2026-12-24
-- Migration 0778 (plan steps DPDP-040, DPDP-041, DPDP-042). Apply AFTER 0777.
-- Status: NOT APPLIED. DRAFT: the owner has NOT approved the public page wording (DPDP-045).
--
-- Purpose: publish / unpublish a client's public page (flag: dpdp.public_page.is_live, false unless published),
-- and the one read a visitor with no sign-in may make: dpdp_public_page(slug).
-- Owner rule (DPDP-045): the first publish for each real client needs the owner's yes. No screen calls publish.
-- The public read returns only a published client, and only: organisation name, policy text with its version
-- and date, and the officer's name, e-mail and designation. No id, phone, address, member or History field.
--
-- Rollback: db/pending-migrations/down/0778_dpdp_public_page.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_publish_page(p_org_id text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_slug text;
begin
  v_m := dpdp.page_editor(p_org_id);
  if not exists (select 1 from dpdp.notice_version n where n.org_id = v_m.org_id and n.doc_kind = 'dpdp_policy') then
    raise exception 'Save the policy text before publishing' using errcode = '22023';
  end if;
  if not exists (select 1 from dpdp.grievance_officer g where g.org_id = v_m.org_id and g.superseded_at is null) then
    raise exception 'Save the Grievance Officer before publishing' using errcode = '22023';
  end if;
  select o.slug into v_slug from dpdp.organisation o where o.id = v_m.org_id;
  insert into dpdp.public_page (org_id, slug, is_live, last_generated_at)
  values (v_m.org_id, v_slug, true, clock_timestamp() at time zone 'UTC')
  on conflict (org_id) do update set is_live = true, last_generated_at = excluded.last_generated_at;
  select p.slug into v_slug from dpdp.public_page p where p.org_id = v_m.org_id;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'Owner' else 'CA firm' end,
    'public_page_published', 'Published the public page');
  return jsonb_build_object('ok', true, 'slug', v_slug);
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
  v_m := dpdp.page_editor(p_org_id);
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

-- No credential. Returns null for every slug that is not live (unknown, unpublished or offboarded alike).
create or replace function public.dpdp_public_page(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', o.name,
    'policy', (select jsonb_build_object('text', n.body_text, 'version', n.version::int, 'savedOn', n.released_on)
               from dpdp.notice_version n where n.org_id = o.id and n.doc_kind = 'dpdp_policy' order by n.version::int desc limit 1),
    'officer', (select jsonb_build_object('name', g.person_name, 'email', g.email, 'designation', g.designation)
                from dpdp.grievance_officer g where g.org_id = o.id and g.superseded_at is null order by g.published_since desc limit 1))
  from dpdp.public_page p join dpdp.organisation o on o.id = p.org_id
  where p.slug = p_slug and p.is_live
    and not exists (select 1 from dpdp.org_offboarding x where x.org_id = o.id)
$$;
revoke all on function public.dpdp_public_page(text) from public;
grant execute on function public.dpdp_public_page(text) to anon, authenticated;

commit;
