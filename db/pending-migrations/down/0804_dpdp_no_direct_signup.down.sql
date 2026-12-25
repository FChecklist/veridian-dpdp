-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-009. Rollback of 0804: takes the two refusals out again.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
create function pg_temp.reword(p_fn regprocedure, p_old text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v_def) > 0 then execute replace(v_def, p_old, ''); end if;
end
$f$;
select pg_temp.reword('public.dpdp_open_account(text,text,text,text,text,text,text,timestamptz,text,text,boolean)',
  $w$if p_account_type = 'institution' then raise exception 'Ask your CA / CS / auditor / lawyer to open your account' using errcode = '42501'; end if;
  $w$);
select pg_temp.reword('public.dpdp_create_my_org(text,text,text,text,boolean)',
  $w$if p_product = 'institution' then raise exception 'Ask your CA / CS / auditor / lawyer to open your account' using errcode = '42501'; end if;
  $w$);
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$if v_firm is null then raise exception 'Only a CA / CS / auditor / lawyer firm account can add a client' using errcode = '42501'; end if;
  $w$);
drop function pg_temp.reword(regprocedure, text);
commit;
