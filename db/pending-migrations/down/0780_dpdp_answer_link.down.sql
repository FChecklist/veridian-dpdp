-- Rollback of 0780. Links already e-mailed stop working. Saved answers stay (0779).
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_timer_discover_recipients(text, text[]);
drop function if exists public.dpdp_apply_answer_link(text, jsonb);
drop function if exists public.dpdp_preview_answer_link(text);
drop function if exists dpdp.answer_link_member(dpdp.icp_answer_token);
drop function if exists public.dpdp_timer_issue_answer_token(text, text, interval);
drop table if exists dpdp.icp_answer_token;
commit;
