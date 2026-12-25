-- DPDP-096: assertions after the committing back-fill, then its rollback. Test database only; made-up .test addresses.
-- Called by run-chain.sh, which creates org_bfc before the back-fill and passes step = 'filled' or 'undone'.
\set ON_ERROR_STOP on
select set_config('zz.step', :'step', false) as step;
do $$
declare v_items int; v_recorded int;
begin
  select count(*) into v_items from dpdp.icp_item where org_id = 'org_bfc';
  select count(*) into v_recorded from dpdp.icp_backfill_row r join dpdp.icp_item i on i.id = r.item_id where r.run_id = 'bf-test' and i.org_id = 'org_bfc';
  if current_setting('zz.step') = 'filled' then
    if v_items <> 12 or v_recorded <> 12 then raise exception 'ASSERT FAILED: expected 12 added and recorded, got % and %', v_items, v_recorded; end if;
  else
    if v_items <> 1 or v_recorded <> 1 then raise exception 'ASSERT FAILED: only the used row should stay, got % and %', v_items, v_recorded; end if;
    if not exists (select 1 from dpdp.icp_item where org_id = 'org_bfc' and name = 'CCTV' and where_held = 'Office') then raise exception 'ASSERT FAILED: the used row was removed'; end if;
    if (select count(*) from dpdp.data_category where org_id = 'org_bfc') <> 1 then raise exception 'ASSERT FAILED: register rows left behind'; end if;
  end if;
end $$;
