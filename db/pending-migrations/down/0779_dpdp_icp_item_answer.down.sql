-- Rollback of 0779. Run 0781 and 0780 down first. The saved answers are dropped with the table; History rows stay.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_answers_all(text);
drop function if exists public.dpdp_answers_submit(text, jsonb);
drop function if exists public.dpdp_answers_mine(text);
drop function if exists dpdp.answer_member(text);
drop function if exists dpdp.save_item_answers(dpdp.membership, jsonb);
drop function if exists dpdp.answer_items(text, text);
drop table if exists dpdp.icp_item_answer;
commit;
