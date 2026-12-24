-- Rollback of 0785. The change table is dropped; current answers and History rows stay.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_answers_undo(text);
drop function if exists public.dpdp_answers_can_undo(text);
drop trigger if exists icp_answer_keep_change on dpdp.icp_item_answer;
drop function if exists dpdp.icp_answer_keep_change();
drop table if exists dpdp.icp_answer_change;
commit;
