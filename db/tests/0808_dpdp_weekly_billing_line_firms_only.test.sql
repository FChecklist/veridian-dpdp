-- 0808: the weekly e-mail names a payment state for firms only; a client's people get 'active'. Test database only; made-up .test addresses.
\set ON_ERROR_STOP on
create schema zz_w;
grant usage on schema zz_w to public;
create function zz_w.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_w.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
-- Every distinct state the builder reports for the members of one organisation, joined into one string ('' when there are none).
create function zz_w.states(p_org text) returns text language sql as
$$ select coalesce(string_agg(distinct d ->> 'subscriptionState', ',' order by d ->> 'subscriptionState'), '')
   from jsonb_array_elements(public.dpdp_timer_build_monday_digests('2027-01-04 03:30:00+00', p_org)) d $$;

select zz_w.as_user('w-ca@fixture.test');
select public.dpdp__create_my_org_core('Weekly Firm', 'firm') ->> 'orgId' as firm \gset
-- The firm's account row must exist before it can add a client (0804 refuses otherwise), so it is created first.
insert into dpdp.account (org_id, account_type, plan_key, locked_monthly_paise, opened_at)
values (:'firm', 'firm', 'firm', 99900, now() at time zone 'UTC') on conflict (org_id) do nothing;
select public.dpdp_create_client_org('Weekly Client', 'institution', 'w-owner@fixture.test') ->> 'orgId' as client \gset
select zz_w.as_user('w-own@fixture.test');
select public.dpdp__create_my_org_core('Weekly Direct', 'institution') ->> 'orgId' as direct \gset
update dpdp.membership set state = 'active' where org_id in (:'firm', :'client', :'direct');
insert into dpdp.account_client (client_org_id, firm_org_id) values (:'client', :'firm') on conflict do nothing;

-- Something to read: both lists must have people, or the checks below prove nothing.
select zz_w.ok(jsonb_array_length(public.dpdp_timer_build_monday_digests('2027-01-04 03:30:00+00', :'client')) > 0, 'the client has people in the digest');
select zz_w.ok(jsonb_array_length(public.dpdp_timer_build_monday_digests('2027-01-04 03:30:00+00', :'firm')) > 0, 'the firm has people in the digest');

-- A client with no payment record, and a client with a trial record: both read 'active'.
delete from dpdp.subscription where org_id = :'client';
select zz_w.ok(zz_w.states(:'client') = 'active', 'client with no payment record: active');
insert into dpdp.subscription (org_id, trial_ends_at, state) values (:'client', (now() at time zone 'UTC') + interval '5 days', 'trial')
  on conflict (org_id) do update set state = 'trial';
select zz_w.ok(zz_w.states(:'client') = 'active', 'client with a trial record: active');

-- A firm that is on trial, or awaiting confirmation, is unchanged.
insert into dpdp.subscription (org_id, trial_ends_at, state) values (:'firm', (now() at time zone 'UTC') + interval '5 days', 'trial')
  on conflict (org_id) do update set state = 'trial';
select zz_w.ok(zz_w.states(:'firm') = 'trial', 'firm on trial: unchanged');
update dpdp.subscription set state = 'awaiting_confirmation' where org_id = :'firm';
select zz_w.ok(zz_w.states(:'firm') = 'awaiting_confirmation', 'firm awaiting confirmation: unchanged');
-- A firm that has paid is unchanged.
update dpdp.subscription set state = 'active' where org_id = :'firm';
select zz_w.ok(zz_w.states(:'firm') = 'active', 'firm active: unchanged');

-- An organisation that is not a client keeps its own state, whatever it is.
delete from dpdp.subscription where org_id = :'direct';
select zz_w.ok(zz_w.states(:'direct') = 'trial', 'not a client, no record: trial as before');
insert into dpdp.subscription (org_id, trial_ends_at, state) values (:'direct', (now() at time zone 'UTC') + interval '5 days', 'trial')
  on conflict (org_id) do update set state = 'trial';
select zz_w.ok(zz_w.states(:'direct') = 'trial', 'not a client, trial: unchanged');
-- An organisation with no recorded setter and no client link is treated as a firm: unchanged.
update dpdp.organisation set set_up_by_membership_id = null where id = :'direct';
select zz_w.ok(not exists (select 1 from dpdp.account_client where client_org_id = :'direct'), 'the no-setter organisation has no client link');
select zz_w.ok(zz_w.states(:'direct') = 'trial', 'no setter and no client link: unchanged (treated as a firm)');
drop schema zz_w cascade;
