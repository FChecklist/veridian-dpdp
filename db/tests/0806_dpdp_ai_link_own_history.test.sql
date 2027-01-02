-- 0806: AI link history, own rows for staff and parent links. Test database only. Structural check of the two function bodies;
-- run-chain.sh applies 0806 (up twice, down, up again) before this file.
\set ON_ERROR_STOP on
do $$
declare
  v_job text := pg_get_functiondef('public.dpdp_ai_link_job(text,text)'::regprocedure);
  v_hist text := pg_get_functiondef('public.dpdp_ai_link_history(text)'::regprocedure);
begin
  if position('ev.actor_identity_id = v_m.identity_id' in v_job) = 0 then raise exception 'ASSERT FAILED: job history has no own-row filter'; end if;
  if position('ev.actor_identity_id = v_m.identity_id' in v_hist) = 0 then raise exception 'ASSERT FAILED: history has no own-row filter'; end if;
  if position('unnest(v_names)' in v_hist) > 0 then raise exception 'ASSERT FAILED: history still matches on job names'; end if;
  -- Privileges unchanged: service_role and app_runtime only.
  if has_function_privilege('authenticated', 'public.dpdp_ai_link_history(text)', 'execute')
     or has_function_privilege('anon', 'public.dpdp_ai_link_job(text,text)', 'execute') then
    raise exception 'ASSERT FAILED: a signed-in or anonymous role can run the AI link functions';
  end if;
  if not (has_function_privilege('service_role', 'public.dpdp_ai_link_history(text)', 'execute')
          and has_function_privilege('app_runtime', 'public.dpdp_ai_link_job(text,text)', 'execute')) then
    raise exception 'ASSERT FAILED: service_role or app_runtime lost execute';
  end if;
end $$;
