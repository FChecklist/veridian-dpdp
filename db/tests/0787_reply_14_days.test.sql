-- Project: DPDP (P07)  Change ID: CHG-DPDP-20261224-001. Run after 0787_pre_fixture.sql and 0787 up.
do $$
declare
  v jsonb;
  v_n integer;
begin
  if (select due_at from dpdp.person_request where id = 'pr_r14_open') <> '2026-01-15+00'::timestamptz then
    raise exception 'ASSERT FAILED: the open request was not moved to arrival + 14 days';
  end if;
  if (select due_at from dpdp.person_request where id = 'pr_r14_done') <> '2026-01-31+00'::timestamptz then
    raise exception 'ASSERT FAILED: a finished request changed';
  end if;
  if (select due_at from dpdp.mail_inbound where id = 'mi_r14_open') <> '2026-01-15+00'::timestamptz then
    raise exception 'ASSERT FAILED: the open grievance ticket was not moved to arrival + 14 days';
  end if;
  select count(*) into v_n from dpdp.mail_inbound where id in ('mi_r14_closed', 'mi_r14_sales') and due_at = '2026-04-01+00'::timestamptz;
  if v_n <> 2 then raise exception 'ASSERT FAILED: a closed or non-request ticket changed'; end if;

  perform set_config('request.jwt.claims', '{"email":"r14@example.test"}', true);
  v := public.dpdp_request_my_right('access', null);
  if not (v ->> 'ok')::boolean then raise exception 'ASSERT FAILED: the request was refused: %', v; end if;
  if (v ->> 'dueAt')::timestamptz <> now() + interval '14 days' then
    raise exception 'ASSERT FAILED: a new request is due % (expected 14 days)', v ->> 'dueAt';
  end if;
  if (select due_at - received_at from dpdp.mail_inbound where ticket_no = v ->> 'ref') <> interval '14 days' then
    raise exception 'ASSERT FAILED: the ticket of a new request is not due in 14 days';
  end if;
end
$$;
