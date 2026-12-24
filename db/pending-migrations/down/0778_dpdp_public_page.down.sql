-- Rollback of 0778. Takes every public page down first, so none stays flagged live without the functions.
\set ON_ERROR_STOP on
begin;
update dpdp.public_page set is_live = false where is_live;
drop function if exists public.dpdp_public_page(text);
drop function if exists public.dpdp_unpublish_page(text);
drop function if exists public.dpdp_publish_page(text);
drop function if exists public.dpdp_set_public_pages(boolean);
drop table if exists dpdp.public_page_switch;
alter table dpdp.public_page drop column if exists notice_version_id;
alter table dpdp.public_page drop column if exists officer_id;
alter table dpdp.public_page drop column if exists published_name;
commit;
