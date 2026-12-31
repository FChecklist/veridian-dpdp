-- 0815: unknown-token calls stop adding log rows at 1000 a day. Test database only.
\set ON_ERROR_STOP on
begin;
do $$
declare v_before bigint; v_out jsonb;
begin
  v_out := public.dpdp_ai_link_log_call('no-such-token-0815', 'GET', '/context');
  if v_out ->> 'callId' is null then raise exception 'ASSERT FAILED: a first unknown call must still be logged'; end if;

  insert into dpdp.ai_link_call (link_id, org_id, method, path)
  select null, null, 'GET', '/context' from generate_series(1, 1000);
  select count(*) into v_before from dpdp.ai_link_call;

  v_out := public.dpdp_ai_link_log_call('no-such-token-0815', 'GET', '/context');
  if v_out ->> 'callId' is not null or v_out ->> 'linkId' is not null or (v_out ->> 'callsLastMinute')::int <> 1 then
    raise exception 'ASSERT FAILED: unexpected answer over the cap: %', v_out;
  end if;
  if (select count(*) from dpdp.ai_link_call) <> v_before then raise exception 'ASSERT FAILED: a row was added over the cap'; end if;
end $$;
rollback;
