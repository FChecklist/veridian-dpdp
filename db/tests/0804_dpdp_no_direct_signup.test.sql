-- 0804: an organisation cannot open its own account; a firm can, and can add a client. Test database only.
\set ON_ERROR_STOP on
create schema zz_d;
create function zz_d.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_d.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_d.refused_with(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm like 'Ask your CA / CS%' then return; end if;
    raise;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_d.as_user('d-org@fixture.test');
select zz_d.refused_with($q$select public.dpdp_open_account('institution', 'Direct School', p_terms_version => '2026-10-13', p_terms_accepted => true)$q$);
select zz_d.refused_with($q$select public.dpdp_create_my_org('Direct School', 'institution', null, '2026-10-13', true)$q$);
select zz_d.ok((select count(*) = 0 from dpdp.organisation where name = 'Direct School'), 'nothing was made');
-- Being a member somewhere is not enough to add a client: a firm account is needed.
select zz_d.as_user('d-plain@fixture.test');
select public.dpdp__create_my_org_core('Plain Org', 'institution') ->> 'orgId' as plain \gset
do $$
begin
  begin
    perform public.dpdp_create_client_org('Free Org', 'institution', 'd-free@fixture.test');
  exception when others then
    if sqlerrm like 'Only a CA / CS%' then return; end if;
    raise;
  end;
  raise exception 'ASSERT FAILED: a member without a firm account added a client';
end $$;
select zz_d.ok((select count(*) = 0 from dpdp.organisation where name = 'Free Org'), 'no organisation was made');
select zz_d.as_user('d-ca@fixture.test');
select public.dpdp_open_account('firm', 'Door Firm', p_terms_version => '2026-10-13', p_terms_accepted => true) ->> 'orgId' as firm \gset
select zz_d.ok((public.dpdp_create_client_org('Door Client', 'institution', 'd-owner@fixture.test') ->> 'orgId') is not null, 'the firm opens a client account');
drop schema zz_d cascade;
