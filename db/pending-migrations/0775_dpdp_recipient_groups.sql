-- Migration 0775 (DPDP, plan step DPDP-049). Apply AFTER 0774.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Seeds the seven recipient groups (decision D-GROUPS) into dpdp.principal_group for every organisation, maps each
-- contact type to one group, and lists recipients by group.
-- OWNER TO CONFIRM: 'associate' maps to 'Third-party and non-employee associates'. No contact type maps to the
-- last three groups.
--
-- Rollback: db/pending-migrations/down/0775_dpdp_recipient_groups.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

alter table dpdp.principal_group add column if not exists group_key text;
alter table dpdp.principal_group drop constraint if exists principal_group_group_key_check;
alter table dpdp.principal_group add constraint principal_group_group_key_check check (group_key in ('all_employees', 'third_party_non_employee', 'vendors', 'customers', 'hods_senior_management', 'internal_dpdp_team', 'ca_cs_auditor_firm'));
create unique index if not exists principal_group_org_key_uq on dpdp.principal_group (org_id, group_key);

create or replace function dpdp.seed_recipient_groups(p_org_id text)
returns void language sql security definer set search_path = '' as $$
  insert into dpdp.principal_group (id, org_id, label, group_key)
  select 'rg_' || p_org_id || '_' || v.k, p_org_id, v.l, v.k
  from (values
      ('all_employees', 'All employees'),
      ('third_party_non_employee', 'Third-party and non-employee associates'),
      ('vendors', 'Vendors'),
      ('customers', 'Customers'),
      ('hods_senior_management', 'HODs and senior management'),
      ('internal_dpdp_team', 'Internal DPDP team'),
      ('ca_cs_auditor_firm', 'CA/CS/Auditor firm')
  ) v(k, l)
  on conflict do nothing
$$;
revoke all on function dpdp.seed_recipient_groups(text) from public, anon, authenticated, app_runtime;

create or replace function dpdp.seed_recipient_groups_on_org()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform dpdp.seed_recipient_groups(new.id);
  return new;
end
$$;
drop trigger if exists seed_recipient_groups on dpdp.organisation;
create trigger seed_recipient_groups after insert on dpdp.organisation
  for each row execute function dpdp.seed_recipient_groups_on_org();

select dpdp.seed_recipient_groups(o.id) from dpdp.organisation o;

create or replace function dpdp.contact_kind_group(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'employee' then 'all_employees'
    when 'associate' then 'third_party_non_employee'
    when 'non_employee_associate' then 'third_party_non_employee'
    when 'third_party_associate' then 'third_party_non_employee'
    when 'vendor' then 'vendors'
    when 'customer' then 'customers'
  end
$$;

-- People with a contact type, by group. Same people may call it as may set the type. Revoked members are left out.
create or replace function public.dpdp_recipients_by_group(p_org_id text)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if v_m.id is null or not (v_m.level = 'owner'
      or exists (select 1 from dpdp.organisation o where o.id = v_m.org_id and o.set_up_by_membership_id = v_m.id)) then
    raise exception 'Only an owner of this organisation can list recipients' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object('key', g.group_key, 'label', g.label, 'recipients', coalesce((
        select jsonb_agg(jsonb_build_object('membershipId', m.id, 'email', ie.email) order by ie.email)
        from dpdp.membership m join dpdp.identity_email ie on ie.identity_id = m.identity_id and ie.is_primary
        where m.org_id = g.org_id and m.state <> 'revoked' and dpdp.contact_kind_group(m.contact_kind) = g.group_key), '[]'::jsonb)
      ) order by g.group_key), '[]'::jsonb)
    from dpdp.principal_group g where g.org_id = v_m.org_id and g.group_key is not null);
end
$$;
revoke all on function public.dpdp_recipients_by_group(text) from public, anon;
grant execute on function public.dpdp_recipients_by_group(text) to authenticated, app_runtime;

commit;
