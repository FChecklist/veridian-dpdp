-- Rollback of 0790. Takes every public page down first (without the approval check, a live page would be shown again),
-- then puts back the publish and public read functions of 0778.
\set ON_ERROR_STOP on
begin;
update dpdp.public_page set is_live = false where is_live;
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

drop function if exists public.dpdp_page_approval_state(text);
drop function if exists public.dpdp_set_public_page_approval(text, boolean);
drop table if exists dpdp.public_page_approval;
commit;
