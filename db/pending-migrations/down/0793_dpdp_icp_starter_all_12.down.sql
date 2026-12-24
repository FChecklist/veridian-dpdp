-- Rollback of 0793: the 0774 body of dpdp.icp_add_starter comes back. Starter rows already made stay.
\set ON_ERROR_STOP on
begin;

create or replace function dpdp.icp_add_starter(p_m dpdp.membership, p_log boolean)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_week date := dpdp.icp_week();
  v_n integer := 0;
  r record;
  v_id text;
begin
  for r in
    select distinct t.data_set from dpdp.obligation ob join dpdp.obligation_template t on t.id = ob.template_id
    where ob.org_id = p_m.org_id and t.part = 2 and t.data_set is not null and btrim(t.data_set) <> '' and ob.state <> 'not_applicable'
    order by t.data_set
  loop
    if not exists (select 1 from dpdp.icp_item x where x.org_id = p_m.org_id and x.kind = 'data_set' and lower(btrim(x.name)) = lower(btrim(r.data_set)) and x.status = 'active') then
      insert into dpdp.icp_item (org_id, kind, name, source, first_seen_week, created_by)
      values (p_m.org_id, 'data_set', btrim(r.data_set), 'starter', v_week, p_m.identity_id) returning id into v_id;
      perform dpdp.icp_mirror(v_id);
      v_n := v_n + 1;
    end if;
  end loop;
  if p_log and v_n > 0 then
    perform public.dpdp__append_event(p_m.org_id, p_m.identity_id, dpdp.icp_actor_label(p_m), 'icp_register_started', 'Started the register from the library: ' || v_n || ' data set(s)');
  end if;
  return v_n;
end
$$;
revoke all on function dpdp.icp_add_starter(dpdp.membership, boolean) from public, anon, authenticated, app_runtime;

commit;
