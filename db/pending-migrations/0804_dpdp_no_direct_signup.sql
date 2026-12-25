-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-009   Date: 2026-12-25
-- Migration 0804. Status: NOT APPLIED to any live database.
--
-- Purpose (owner rule): accounts are opened by CA / CS / auditor / lawyer firms. An organisation can no longer open its own.
-- Accounts that organisations already opened are not touched and keep working.
--
-- Rollback: db/pending-migrations/down/0804_dpdp_no_direct_signup.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_new in v_def) > 0 then return; end if;
  if position(p_old in v_def) = 0 then raise exception 'the expected line was not found in %', p_fn; end if;
  execute replace(v_def, p_old, p_new);
end
$f$;

-- One refusal in each of the two public sign-up doors. A firm adding a client uses another function and is not affected.
select pg_temp.reword('public.dpdp_open_account(text,text,text,text,text,text,text,timestamptz,text,text,boolean)',
  $w$perform set_config('dpdp.terms_ok', 'on', true);$w$,
  $w$if p_account_type = 'institution' then raise exception 'Ask your CA / CS / auditor / lawyer to open your account' using errcode = '42501'; end if;
  perform set_config('dpdp.terms_ok', 'on', true);$w$);
select pg_temp.reword('public.dpdp_create_my_org(text,text,text,text,boolean)',
  $w$perform dpdp.terms_require('K2', p_terms_version, p_terms_accepted);$w$,
  $w$if p_product = 'institution' then raise exception 'Ask your CA / CS / auditor / lawyer to open your account' using errcode = '42501'; end if;
  perform dpdp.terms_require('K2', p_terms_version, p_terms_accepted);$w$);

-- Adding a client needs a firm account. Without one the new organisation would belong to no account at all.
select pg_temp.reword('public.dpdp_create_client_org(text,text,text,text)',
  $w$v_res := public.dpdp__create_client_org_core(p_name, p_product, p_owner_email);$w$,
  $w$if v_firm is null then raise exception 'Only a CA / CS / auditor / lawyer firm account can add a client' using errcode = '42501'; end if;
  v_res := public.dpdp__create_client_org_core(p_name, p_product, p_owner_email);$w$);
drop function pg_temp.reword(regprocedure, text, text);
commit;
