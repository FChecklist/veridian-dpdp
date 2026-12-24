-- DPDP-068: four simulated weeks on the throwaway database with stubs (no e-mail is sent; the digest row is written through the
-- timer's own record function, the weekly record row is inserted with that week's Monday). The last week runs twice.
-- Uses the organisation made by 0782_0786_decisions_history.test.sql.
\set ON_ERROR_STOP on
select id as client from dpdp.organisation where name = 'DH Client' \gset
select m.id as staff, m.identity_id as staff_identity from dpdp.membership m join dpdp.identity i on i.id = m.identity_id
  where m.org_id = :'client' and i.primary_email = 'dh-staff@fixture.test' \gset
create table zz_dh.sim (week int primary key, monday date, at timestamptz);
insert into zz_dh.sim select n, date '2027-03-01' + 7 * (n - 1), timestamptz '2027-03-01 01:00+00' + make_interval(weeks => n - 1) from generate_series(1, 4) n;

create function zz_dh.week(p_org text, p_staff text, p_identity text, p_week int) returns void language plpgsql as $$
declare
  w zz_dh.sim;
  x jsonb;
begin
  select * into w from zz_dh.sim where week = p_week;
  perform public.dpdp_timer_record_email_send(p_org, p_staff, p_identity, '{}', 'monday_digest', dpdp.monday_week_key(w.at),
    'dh-staff@fixture.test', 'digest', 'dry_run', 'stub');
  perform zz_dh.as_user('dh-staff@fixture.test');
  if not exists (select 1 from dpdp.icp_item_answer where item_id = 'dh_item_2' and membership_id = p_staff and where_text = 'Week ' || p_week) then
    perform public.dpdp_answers_submit(p_org, jsonb_build_array(jsonb_build_object('itemId', 'dh_item_2', 'holds', true, 'where', 'Week ' || p_week)));
  end if;
  perform zz_dh.as_user('dh-owner@fixture.test');
  perform public.dpdp_decision_record(p_org, 'dh_item_2', 'move_to_link', 'https://files.example.test/week-' || p_week);
  for x in select * from jsonb_array_elements(public.dpdp_decision_email_due()) loop
    perform public.dpdp_decision_email_record_dry_run(x ->> 'decisionId', x ->> 'membershipId', 'decision', 'stub');
  end loop;
  for x in select * from jsonb_array_elements(public.dpdp_history_email_due(w.at)) loop
    if x ->> 'membershipId' = p_staff then perform public.dpdp_history_email_record_dry_run(p_staff, 'history', 'stub', w.at); end if;
  end loop;
  insert into dpdp.icp_run (org_id, stage, week_start, by_kind, actor_label, outcome)
  select p_org, 'identify', w.monday, 'software', 'Automatic helper', 'ok'
  where not exists (select 1 from dpdp.icp_run r where r.org_id = p_org and r.week_start = w.monday);
end $$;

select count(*) as mail0 from dpdp.email_send where org_id = :'client' \gset
select zz_dh.week(:'client', :'staff', :'staff_identity', n) from generate_series(1, 4) n order by n;
select count(*) as mail1 from dpdp.email_send where org_id = :'client' \gset
select count(*) as dec1 from dpdp.icp_decision where org_id = :'client' \gset
-- re-run of the last week: nothing new.
select zz_dh.week(:'client', :'staff', :'staff_identity', 4);
select zz_dh.ok((select count(*) = :mail1 from dpdp.email_send where org_id = :'client'), 're-run writes no e-mail row');
select zz_dh.ok((select count(*) = :dec1 from dpdp.icp_decision where org_id = :'client'), 're-run writes no decision');

select s.week, s.monday,
  (select count(*) from dpdp.email_send e where e.membership_id = :'staff' and e.kind = 'monday_digest' and e.period_key = dpdp.monday_week_key(s.at)) as digest_rows,
  (select count(*) from dpdp.email_send e where e.membership_id = :'staff' and e.kind = 'weekly_history' and e.period_key = dpdp.monday_week_key(s.at)) as history_rows,
  (select count(*) from dpdp.icp_decision d where d.org_id = :'client' and d.link = 'https://files.example.test/week-' || s.week) as decisions,
  (select count(*) from dpdp.icp_run r where r.org_id = :'client' and r.week_start = s.monday) as run_rows
from zz_dh.sim s order by s.week;
select count(*) as duplicate_email_send_rows from (
  select 1 from dpdp.email_send where org_id = :'client' and period_key is not null group by membership_id, kind, period_key having count(*) > 1) d;
select zz_dh.ok((:mail1 - :mail0) = 12, 'twelve rows: digest, decision and history for each of four weeks');
select zz_dh.ok((select count(*) = 4 from dpdp.icp_run r join zz_dh.sim s on s.monday = r.week_start where r.org_id = :'client'), 'one weekly record per week');
select zz_dh.ok((select (dpdp.icp_chain_check(:'client') ->> 'intact')::boolean), 'chain intact after four weeks');
