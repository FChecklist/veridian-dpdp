-- Rollback of 0773. Run the 0775 rollback first. The stored contact types are lost.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_set_contact_kind(text, text, text);
alter table dpdp.membership drop constraint if exists membership_contact_kind_check;
alter table dpdp.membership drop column if exists contact_kind;
commit;
