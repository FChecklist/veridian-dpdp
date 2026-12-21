-- Checks after the 0768 rollback (run-chain.sh, full mode only). app_runtime must
-- hold INSERT, UPDATE and DELETE on dpdp.membership again, as 0415 granted them.
-- The do block raises an error when one is missing, and psql stops on it.
do $$
begin
  if not (has_table_privilege('app_runtime', 'dpdp.membership', 'INSERT')
    and has_table_privilege('app_runtime', 'dpdp.membership', 'UPDATE')
    and has_table_privilege('app_runtime', 'dpdp.membership', 'DELETE')) then
    raise exception 'ASSERT FAILED: app_runtime lacks INSERT, UPDATE or DELETE on dpdp.membership after the 0768 rollback';
  end if;
end
$$;
