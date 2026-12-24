-- 0795: the appointment type is chosen, never pre-set. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_am;
grant usage on schema zz_am to public;
create function zz_am.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_am.refused(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
exception when others then
  if sqlstate <> '22023' then raise; end if;
end $$;
create function zz_am.mode(p_org text) returns text language sql as
$$ select appointment_mode::text from dpdp.grievance_officer where org_id = p_org and superseded_at is null $$;

select zz_am.ok((select count(*) = 1 from pg_proc where proname = 'dpdp_save_officer'), 'exactly one dpdp_save_officer');
select zz_am.ok((select column_default is null from information_schema.columns
  where table_schema = 'dpdp' and table_name = 'grievance_officer' and column_name = 'appointment_mode'), 'the column has no default');

select set_config('request.jwt.claims', '{"email":"am-ca@fixture.test"}', false);
select public.dpdp__create_my_org_core('AM Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('AM Client', 'firm', 'am-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
select set_config('request.jwt.claims', '{"email":"am-owner@fixture.test"}', false);

-- First officer: missing, empty or unknown value is refused and writes nothing.
select zz_am.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', 'First Person', 'first@fixture.test'));
select zz_am.refused(format('select public.dpdp_save_officer(%L, %L, %L, null, %L)', :'client', 'First Person', 'first@fixture.test', ''));
select zz_am.refused(format('select public.dpdp_save_officer(%L, %L, %L, null, %L)', :'client', 'First Person', 'first@fixture.test', 'other'));
select zz_am.ok((select count(*) = 0 from dpdp.grievance_officer where org_id = :'client'), 'a refused save writes nothing');
select public.dpdp_save_officer(:'client', 'First Person', 'first@fixture.test', p_appointment_mode => 'board_resolution');
select zz_am.ok(zz_am.mode(:'client') = 'board_resolution', 'the chosen value is stored');
-- Same person, not sent: kept. Sent: changed.
select public.dpdp_save_officer(:'client', 'First Person', 'first@fixture.test', 'Director');
select zz_am.ok(zz_am.mode(:'client') = 'board_resolution', 'same person keeps the value');
select public.dpdp_save_officer(:'client', 'First Person', 'first@fixture.test', null, 'outsourced');
select zz_am.ok(zz_am.mode(:'client') = 'outsourced', 'the value can be changed');
-- A different person never takes over the earlier person's value.
select zz_am.refused(format('select public.dpdp_save_officer(%L, %L, %L)', :'client', 'Next Person', 'next@fixture.test'));
select zz_am.ok((select count(*) = 1 from dpdp.grievance_officer where org_id = :'client' and superseded_at is null and email = 'first@fixture.test'),
  'a refused save leaves the current officer in place');
select public.dpdp_save_officer(:'client', 'Next Person', 'next@fixture.test', null, 'office_order');
select zz_am.ok(zz_am.mode(:'client') = 'office_order', 'a chosen office order is stored');
drop schema zz_am cascade;
