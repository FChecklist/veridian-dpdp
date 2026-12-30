-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-001. Rollback of 0808. No other migration needs to come off first.
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';
create function pg_temp.reword(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $f$
declare v_def text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v_def) > 0 then execute replace(v_def, p_old, p_new); end if;
end
$f$;
select pg_temp.reword('dpdp.build_monday_digests(timestamptz,text)',
  $w$case when exists (select 1 from dpdp.account_client ac where ac.client_org_id = m.org_id)
             or exists (select 1 from dpdp.organisation o2 join dpdp.membership m2 on m2.id = o2.set_up_by_membership_id
                         where o2.id = m.org_id and m2.level <> 'owner'
                          and coalesce(o2.product, 'firm') <> 'firm')
        then 'active' else coalesce(sub.state, 'trial') end as "subscriptionState"$w$,
  $w$coalesce(sub.state, 'trial') as "subscriptionState"$w$);
drop function pg_temp.reword(regprocedure, text, text);
commit;
