-- Why this file exists: P07 (DPDP), step DPDP-012, 2026-12-23.
-- run-chain.sh now replays the ICP files 0761 to 0763 so the tests run on a closer copy of the
-- production chain. This check fails loudly if any of those files was skipped or changed shape,
-- instead of letting the later tests pass on a database that quietly lacks the ICP objects.
-- Test database only. Reads the catalog; it writes nothing.
\set ON_ERROR_STOP on

do $$
declare
  v_missing text := '';
  t text;
  f text;
begin
  -- Tables created by 0761 and 0762.
  foreach t in array array['dpdp.icp_item', 'dpdp.icp_run', 'dpdp.icp_evidence', 'dpdp.icp_erasure'] loop
    if to_regclass(t) is null then v_missing := v_missing || ' table ' || t; end if;
  end loop;

  -- Functions created by 0761, 0762 and 0763 (names only: the exact signatures are in the copies).
  foreach f in array array[
    'dpdp__append_event', 'dpdp_icp_register', 'dpdp_icp_status',          -- 0761
    'dpdp_icp_request_log', 'dpdp_icp_evidence_pack',                      -- 0762
    'dpdp_timer_icp_weekly'                                                -- 0763
  ] loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f) then
      v_missing := v_missing || ' function public.' || f;
    end if;
  end loop;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'dpdp' and p.proname = 'icp_chain_check') then
    v_missing := v_missing || ' function dpdp.icp_chain_check';
  end if;

  -- Column added to dpdp.grievance by 0762 (0769 relies on it; 0769 also adds it if absent).
  if not exists (select 1 from information_schema.columns where table_schema = 'dpdp' and table_name = 'grievance' and column_name = 'received_at') then
    v_missing := v_missing || ' column dpdp.grievance.received_at';
  end if;

  if v_missing <> '' then
    raise exception 'ASSERT FAILED: the ICP reference files were not fully applied. Missing:%', v_missing;
  end if;
end $$;
