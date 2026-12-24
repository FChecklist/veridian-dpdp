\set ON_ERROR_STOP on
-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-005   Date: 2026-12-24
-- Purpose: plain wording (audit of 2026-12-24) for database messages and History lines.
-- How: each function is re-created from its current definition with only the quoted text changed, so no logic is copied or edited by hand.
begin;

create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v_def) > 0 then
    execute replace(v_def, p_old, p_new);
  elsif position(p_new in v_def) = 0 then
    raise exception 'wording not found in %', p_fn;
  end if;
end
$f$;

select pg_temp.reword('public.dpdp_queue_owner_invite(text,text)', $w$Only an owner of this organisation can invite an owner$w$, $w$Only an owner, or the person who set up this organisation, can invite an owner$w$);
select pg_temp.reword('public.dpdp_queue_owner_invite(text,text)', $w$No pending owner invitation with that id in this organisation$w$, $w$No owner invitation is waiting. It may have been accepted or expired.$w$);
select pg_temp.reword('public.dpdp_queue_owner_invite(text,text)', $w$'Owner invitation queued, membership ' || v_t.id$w$, $w$'Saved an owner invitation (not sent yet)'$w$);
select pg_temp.reword('public.dpdp_set_contact_kind(text,text,text)', $w$Only an owner of this organisation can set a contact type$w$, $w$Only an owner, or the person who set up this organisation, can set a contact type$w$);
select pg_temp.reword('public.dpdp_recipients_by_group(text)', $w$Only an owner of this organisation can list recipients$w$, $w$Only an owner, or the person who set up this organisation, can list recipients$w$);
select pg_temp.reword('dpdp.page_editor(text)', $w$Only an owner of this organisation can change this$w$, $w$Only an owner, or the person who set up this organisation, can change this$w$);
select pg_temp.reword('public.dpdp_unpublish_page(text)', $w$Only an owner of this organisation can change this$w$, $w$Only an owner, or the person who set up this organisation, can change this$w$);
select pg_temp.reword('dpdp.save_item_answers(dpdp.membership,jsonb)', $w$That is not an answer this link can record.$w$, $w$That answer cannot be saved. Reload the page and try again.$w$);
select pg_temp.reword('public.dpdp_apply_answer_link(text,jsonb)', $w$That is not an answer this link can record.$w$, $w$That answer cannot be saved. Reload the page and try again.$w$);
select pg_temp.reword('public.dpdp_decision_record(text,text,text,text)', $w$Say delete or move to a link$w$, $w$Choose Delete or Move to link$w$);
select pg_temp.reword('public.dpdp_decision_email_record_dry_run(text,text,text,text)', $w$'Recorded a decision e-mail (dry run), membership ' || v_m.id$w$, $w$'Prepared a decision e-mail (test only, not sent)'$w$);
select pg_temp.reword('public.dpdp_history_email_record_dry_run(text,text,text,timestamp with time zone)', $w$'Recorded a weekly history e-mail (dry run), membership ' || v_m.id$w$, $w$'Prepared a weekly history e-mail (test only, not sent)'$w$);
select pg_temp.reword('public.dpdp_set_public_page_approval(text,boolean)', $w$'Owner only'$w$, $w$'Only the platform owner can do this'$w$);
select pg_temp.reword('public.dpdp_publish_page(text)', $w$This public page is waiting for approval$w$, $w$This public page is not approved yet$w$);

drop function pg_temp.reword(regprocedure, text, text);
commit;
