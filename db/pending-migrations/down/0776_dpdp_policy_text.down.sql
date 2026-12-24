-- Rollback of 0776. Run the 0778 and 0777 down files first: they use dpdp.page_editor.
-- Saved policy rows and History rows are KEPT (they are records); only the functions go.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_policy_state(text);
drop function if exists public.dpdp_save_policy(text, text);
drop function if exists dpdp.page_editor(text);
commit;
