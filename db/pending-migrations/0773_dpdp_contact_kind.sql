-- Migration 0773 (DPDP, plan step DPDP-029). Apply AFTER 0772.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- dpdp.membership gets contact_kind (the six contact types, decision D-CONTACT) and an RPC to set it.
-- Who may set it: an active owner of the organisation, or the member who set it up (the accountant firm). Staff may not.
--
-- Rollback: db/pending-migrations/down/0773_dpdp_contact_kind.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.membership add column if not exists contact_kind text;
alter table dpdp.membership drop constraint if exists membership_contact_kind_check;
alter table dpdp.membership add constraint membership_contact_kind_check
  check (contact_kind in ('customer', 'vendor', 'employee', 'associate', 'non_employee_associate', 'third_party_associate'));

-- p_kind null clears the type. The address only finds the person inside this organisation; nothing is written about it.
create or replace function public.dpdp_set_contact_kind(p_org_id text, p_email text, p_kind text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_target text;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can set a contact type' using errcode = '42501';
  end if;
  select t.id into v_target from dpdp.membership t
  join dpdp.identity_email ie on ie.identity_id = t.identity_id
  where t.org_id = v_m.org_id and lower(ie.email) = lower(btrim(p_email)) and t.state <> 'revoked'
  limit 1;
  if v_target is null then
    raise exception 'Nobody with that address is in this organisation' using errcode = '22023';
  end if;
  update dpdp.membership set contact_kind = p_kind where id = v_target;
  return jsonb_build_object('ok', true, 'membershipId', v_target, 'contactKind', p_kind);
end
$$;
revoke all on function public.dpdp_set_contact_kind(text, text, text) from public, anon;
grant execute on function public.dpdp_set_contact_kind(text, text, text) to authenticated, app_runtime;

commit;
