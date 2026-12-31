-- Migration 0812 (DPDP, DP-39). Apply AFTER 0764. Status: NOT APPLIED. The owner is asked again before it is applied.
--
-- When the firm adds a client it may also give the owner's name and one colleague from the firm. The colleague can sign in
-- and is the client's CA manager. Only the firm that set the client up can do this.
--
-- Rollback: db/pending-migrations/down/0812_dpdp_client_contacts.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.membership add column if not exists contact_name text;

create or replace function public.dpdp_set_client_contacts(p_org_id text, p_owner_name text, p_colleague_name text, p_colleague_email text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_owner_name text := nullif(left(btrim(coalesce(p_owner_name, '')), 120), '');
  v_name text := nullif(left(btrim(coalesce(p_colleague_name, '')), 120), '');
  v_email text := lower(btrim(coalesce(p_colleague_email, '')));
  v_m dpdp.membership;
  v_identity text;
  v_member dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id) then
    raise exception 'Only the firm that set this client up can do this' using errcode = '42501';
  end if;
  if v_owner_name is not null then
    update dpdp.membership set contact_name = v_owner_name where org_id = v_m.org_id and level = 'owner' and state = 'pending';
  end if;
  if v_email <> '' then
    if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      raise exception 'That does not look like an email address' using errcode = '22023';
    end if;
    v_identity := public.dpdp__find_or_create_identity(v_email);
    if exists (select 1 from dpdp.membership x where x.org_id = v_m.org_id and x.identity_id = v_identity and x.level = 'owner') then
      raise exception 'That person is already in this organisation in another role' using errcode = '22023';
    end if;
    v_member := public.dpdp__find_or_create_membership(v_m.org_id, v_identity);
    update dpdp.membership set contact_name = coalesce(v_name, contact_name) where id = v_member.id;
    update dpdp.obligation o set assigned_person_id = v_identity
    from dpdp.obligation_template t
    where t.id = o.template_id and o.org_id = v_m.org_id and t.role_tag = 'CAMGR' and o.assigned_person_id is null;
    perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, 'The accountant partner', 'membership_named_in_role', 'Named a colleague as CA manager');
  end if;
  return jsonb_build_object('ok', true);
end
$$;

revoke all on function public.dpdp_set_client_contacts(text, text, text, text) from public, anon;
grant execute on function public.dpdp_set_client_contacts(text, text, text, text) to authenticated, app_runtime;

commit;
