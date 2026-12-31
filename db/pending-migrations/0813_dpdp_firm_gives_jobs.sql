-- Migration 0813 (DPDP, DP-20). Apply AFTER 0771 and 0811. Status: NOT APPLIED. The owner is asked again before it is applied.
--
-- The firm that set a client up may give that client's jobs to people, not only the client's owner. Each change is written to the client's
-- History as done by the accountant partner, so the owner sees it. No table or column changes.
--
-- Rollback: db/pending-migrations/down/0813_dpdp_firm_gives_jobs.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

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
  -- DP-20: the firm that set this client up may give jobs too; everybody else is refused as before.
  if v_m.level <> 'owner' and not exists (select 1 from dpdp.organisation g where g.id = v_o.org_id and g.set_up_by_membership_id = v_m.id) then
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
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'The accountant partner' end, 'obligation_assigned', 'Assigned "' || coalesce(v_name, 'a job') || '" to a person');
  return jsonb_build_object('ok', true);
end
$$;

commit;
