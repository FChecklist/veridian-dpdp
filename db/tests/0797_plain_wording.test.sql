-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-005. Run after 0797 up: each function carries the new words and not the old.
do $t$
declare r record;
begin
  for r in select * from (values
    ('public.dpdp_queue_owner_invite(text,text)', $w$Only an owner of this organisation can invite an owner$w$, $w$Only an owner, or the person who set up this organisation, can invite an owner$w$),
    ('public.dpdp_queue_owner_invite(text,text)', $w$No pending owner invitation with that id in this organisation$w$, $w$No owner invitation is waiting. It may have been accepted or expired.$w$),
    ('public.dpdp_queue_owner_invite(text,text)', $w$'Owner invitation queued, membership ' || v_t.id$w$, $w$'Saved an owner invitation (not sent yet)'$w$),
    ('public.dpdp_set_contact_kind(text,text,text)', $w$Only an owner of this organisation can set a contact type$w$, $w$Only an owner, or the person who set up this organisation, can set a contact type$w$),
    ('public.dpdp_recipients_by_group(text)', $w$Only an owner of this organisation can list recipients$w$, $w$Only an owner, or the person who set up this organisation, can list recipients$w$),
    ('dpdp.page_editor(text)', $w$Only an owner of this organisation can change this$w$, $w$Only an owner, or the person who set up this organisation, can change this$w$),
    ('public.dpdp_unpublish_page(text)', $w$Only an owner of this organisation can change this$w$, $w$Only an owner, or the person who set up this organisation, can change this$w$),
    ('dpdp.save_item_answers(dpdp.membership,jsonb)', $w$That is not an answer this link can record.$w$, $w$That answer cannot be saved. Reload the page and try again.$w$),
    ('public.dpdp_apply_answer_link(text,jsonb)', $w$That is not an answer this link can record.$w$, $w$That answer cannot be saved. Reload the page and try again.$w$),
    ('public.dpdp_decision_record(text,text,text,text)', $w$Say delete or move to a link$w$, $w$Choose Delete or Move to link$w$),
    ('public.dpdp_decision_email_record_dry_run(text,text,text,text)', $w$'Recorded a decision e-mail (dry run), membership ' || v_m.id$w$, $w$'Prepared a decision e-mail (test only, not sent)'$w$),
    ('public.dpdp_history_email_record_dry_run(text,text,text,timestamp with time zone)', $w$'Recorded a weekly history e-mail (dry run), membership ' || v_m.id$w$, $w$'Prepared a weekly history e-mail (test only, not sent)'$w$),
    ('public.dpdp_set_public_page_approval(text,boolean)', $w$'Owner only'$w$, $w$'Only the platform owner can do this'$w$),
    ('public.dpdp_publish_page(text)', $w$This public page is waiting for approval$w$, $w$This public page is not approved yet$w$)
  ) as x(fn, old_text, new_text) loop
    if position(r.old_text in pg_get_functiondef(r.fn::regprocedure)) > 0 or position(r.new_text in pg_get_functiondef(r.fn::regprocedure)) = 0 then
      raise exception 'ASSERT FAILED: 0797 wording of %', r.fn;
    end if;
  end loop;
end
$t$;
