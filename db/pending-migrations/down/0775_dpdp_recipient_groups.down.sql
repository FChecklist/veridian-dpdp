-- Rollback of 0775. Removes only the seeded groups; it stops if a consent campaign already uses one.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_recipients_by_group(text);
drop function if exists dpdp.contact_kind_group(text);
drop trigger if exists seed_recipient_groups on dpdp.organisation;
drop function if exists dpdp.seed_recipient_groups_on_org();
drop function if exists dpdp.seed_recipient_groups(text);
delete from dpdp.principal_group where group_key is not null;
drop index if exists dpdp.principal_group_org_key_uq;
alter table dpdp.principal_group drop constraint if exists principal_group_group_key_check;
alter table dpdp.principal_group drop column if exists group_key;
commit;
