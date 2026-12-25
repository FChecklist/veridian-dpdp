-- 0798: points 21, 23, 24, 27, 30 to 37. Test database only; made-up .test addresses; nothing is sent.
\set ON_ERROR_STOP on
create schema zz_p;
grant usage on schema zz_p to public;
create function zz_p.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_p.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create function zz_p.refused(p_sql text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    return;
  end;
  raise exception 'ASSERT FAILED: not refused: %', p_sql;
end $$;

select zz_p.as_user('r-ca@fixture.test');
select public.dpdp__create_my_org_core('Records Firm', 'firm') ->> 'orgId' as firm \gset
select public.dpdp_create_client_org('Records Client', 'firm', 'r-owner@fixture.test') ->> 'orgId' as client \gset
update dpdp.membership set state = 'active', can_sign = true where org_id = :'client' and level = 'owner';
insert into dpdp.icp_item (org_id, kind, name, first_seen_week, recipients, retention_days, retention_start)
values (:'client', 'data_set', 'Old forms', dpdp.icp_week(), 'Storage helper', 10, current_date - 40) returning id as item \gset
insert into dpdp.icp_item (org_id, kind, name, first_seen_week, agreement_status)
values (:'client', 'vendor', 'Storage helper', dpdp.icp_week(), 'none') returning id as vendor \gset

-- Point 30: exactly one deletion task per line and start date, and nothing is deleted.
select zz_p.ok(dpdp.icp_retention_tasks() = 1, 'one task made');
select zz_p.ok(dpdp.icp_retention_tasks() = 0, 'not made twice');
select zz_p.ok((select count(*) = 1 from dpdp.icp_item where id = :'item'), 'the line is still there');
select id as task from dpdp.icp_erasure where item_id = :'item' \gset

-- Point 31: done is refused until the recipients were told.
select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_erasure_close(%L, %L, %L)', :'client', :'task', '{"state":"done"}'));
select public.dpdp_icp_erasure_told(:'client', :'task', current_date);
select public.dpdp_icp_erasure_close(:'client', :'task', '{"state":"done","method":"Shredded"}');

-- Points 27 and 32.
select public.dpdp_icp_item_extra(:'client', :'item', '{"locationZone":"outside_india","childExemptionReason":"Exempt class of school records"}');
select zz_p.refused(format('select public.dpdp_icp_item_extra(%L, %L, %L)', :'client', :'item', '{"locationZone":"mars"}'));
select zz_p.ok(public.dpdp_icp_evidence_pack(:'client') -> 'outsideIndia' -> 0 ->> 'name' = 'Old forms', 'pack lists data outside India');
select zz_p.ok((public.dpdp_icp_evidence_pack(:'client') -> 'totals' ->> 'weeklyRecord') is not null, 'pack counts the weekly record');
insert into dpdp.icp_run (org_id, stage, week_start, by_kind, outcome) select :'client', 'prove', dpdp.icp_week(), 'software', 'ok' from generate_series(1, 201);
select zz_p.ok((public.dpdp_icp_evidence_pack(:'client') ->> 'truncated')::boolean, 'a cut weekly record is said');

-- Point 21: grievances and the 14-day first reply are on the daily list.
select public.dpdp_icp_request_log(:'client', jsonb_build_object('type', 'grievance', 'summary', 'Late answer', 'receivedOn', (current_date - 20)::text)) ->> 'ref' as gr \gset
select zz_p.ok((select (x ->> 'noFirstReply')::boolean from jsonb_array_elements(dpdp.legal_clocks(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr'), 'grievance flagged');
select zz_p.ok((select (x ->> 'firstReplyLate')::boolean from jsonb_array_elements(public.dpdp_icp_followups(:'client') -> 'requests') x where x ->> 'ref' = :'gr'), 'screen shows it');
select public.dpdp_icp_first_reply(:'client', :'gr');
select zz_p.refused(format('select public.dpdp_icp_first_reply(%L, %L)', :'client', :'gr'));
select zz_p.ok((select not (x ->> 'noFirstReply')::boolean from jsonb_array_elements(dpdp.legal_clocks(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr'), 'flag gone, still due soon or not listed')
  where exists (select 1 from jsonb_array_elements(dpdp.legal_clocks(now(), :'client') -> 'rights') x where x ->> 'ref' = :'gr');

-- Points 23 and 24.
select public.dpdp_icp_breach_log(:'client', '{"description":"A drive with forms was lost"}') ->> 'id' as breach \gset
select public.dpdp_icp_breach_update(:'client', :'breach', '{"boardNotified":true,"individualsNotified":false}');
select zz_p.refused(format('select public.dpdp_icp_breach_notice(%L, %L, %L)', :'client', :'breach', '{"consequences":"x","sentOn":"2026-01-02","sentCount":3}'));
select public.dpdp_icp_breach_notice(:'client', :'breach', jsonb_build_object('consequences', 'Forms may be read', 'steps', 'Locks changed', 'personCanDo', 'Watch for calls', 'contact', 'Office desk', 'sentOn', current_date::text, 'sentCount', 3));
select zz_p.ok(jsonb_array_length(dpdp.legal_clocks(now(), :'client') -> 'leaks') = 1, 'the detailed report keeps the alert on');
select public.dpdp_icp_breach_update(:'client', :'breach', '{"boardDetailed":true}');
select zz_p.ok(jsonb_array_length(dpdp.legal_clocks(now(), :'client') -> 'leaks') = 0, 'all three recorded: no alert');

-- Point 33.
select public.dpdp_icp_evidence_add(:'client', '{"kind":"policy","title":"Access rules","reference":"Office file"}') ->> 'id' as ev \gset
select id as job from dpdp.obligation where org_id = :'client' limit 1 \gset
select public.dpdp_icp_evidence_renewal(:'client', :'ev', :'job', current_date - 1);
select zz_p.ok((public.dpdp_icp_followups(:'client') -> 'renewals' -> 0 ->> 'due')::boolean, 'renewal is due');

-- Point 35: the firm sees counts for its own clients only.
select zz_p.as_user('r-ca@fixture.test');
select zz_p.ok((select (x ->> 'unsignedHelpers')::int = 1 and (x ->> 'openRequests')::int = 1 from jsonb_array_elements(public.dpdp_my_client_risks()) x where x ->> 'orgId' = :'client'), 'risk counts');
select zz_p.as_user('r-stranger@fixture.test');
select zz_p.refused('select public.dpdp_my_client_risks()');

-- Point 36: only the firm signs; the copy cannot be changed.
select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_review_sign(%L, %L)', :'client', '{"periodFrom":"2026-01-01","periodTo":"2026-03-31","reviewerName":"Owner Person"}'));
select zz_p.as_user('r-ca@fixture.test');
select public.dpdp_icp_review_sign(:'client', '{"periodFrom":"2026-01-01","periodTo":"2026-03-31","reviewerName":"Firm Reviewer","remarks":"Internal look"}');
select zz_p.ok((select sha256 = encode(sha256(convert_to(pack::text, 'UTF8')), 'hex') from dpdp.icp_review where org_id = :'client'), 'fingerprint matches the stored copy');
select zz_p.refused($q$update dpdp.icp_review set remarks = 'changed'$q$);
select zz_p.refused($q$delete from dpdp.icp_review$q$);

-- Point 37: the owner ends the engagement.
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'client', 'Records Client'));
select zz_p.as_user('r-owner@fixture.test');
select zz_p.refused(format('select public.dpdp_client_exit_export(%L)', :'client'));
select zz_p.refused(format('select public.dpdp_client_exit(%L, %L)', :'client', 'Wrong name'));
select zz_p.ok((public.dpdp_client_exit(:'client', 'Records Client') ->> 'firmPeopleRemoved')::int = 1, 'firm removed');
select zz_p.ok(public.dpdp_client_exit_export(:'client') -> 'tables' ? 'icp_item', 'the owner downloads the records');
select zz_p.ok((select count(*) > 0 from dpdp.event where org_id = :'client'), 'History kept');
select zz_p.as_user('r-ca@fixture.test');
select zz_p.refused(format('select public.dpdp_icp_followups(%L)', :'client'));
select zz_p.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'History chain intact');
drop schema zz_p cascade;
