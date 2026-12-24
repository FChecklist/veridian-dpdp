-- Checks after the 0770 rollback (run-chain.sh, full mode only): the 0415 grants are back.
do $$
declare
  r text;
begin
  foreach r in array array['app_runtime', 'service_role'] loop
    if not (has_table_privilege(r, 'dpdp.event', 'UPDATE') and has_table_privilege(r, 'dpdp.event', 'DELETE')) then
      raise exception 'ASSERT FAILED: % lacks UPDATE or DELETE on dpdp.event after the 0770 rollback', r;
    end if;
  end loop;
end
$$;
