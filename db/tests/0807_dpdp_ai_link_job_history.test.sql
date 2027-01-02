-- 0807: AI link history. A staff or parent link sees every entry on a job it holds (any writer), with open/closed and who did it,
-- and nothing about other people's jobs. Old rows with no job id show to organiser-level links only. Test database only; made-up
-- fixtures on the reserved .test domain. run-chain.sh applies 0807 (up twice, down, up again) before this file.
\set ON_ERROR_STOP on
create schema zz_j;
grant usage on schema zz_j to public;
create function zz_j.ok(p_ok boolean, p_msg text) returns void language plpgsql as
$$ begin if not coalesce(p_ok, false) then raise exception 'ASSERT FAILED: %', p_msg; end if; end $$;
create function zz_j.as_user(p_email text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('email', p_email)::text, false) $$;
create table zz_j.tok (who text primary key, token text not null);

-- Structure: one seven-argument writer, no six-argument one; the job id is not in the hashed text; the readers do not match names.
do $$
declare
  v_def text;
  v_canon text;
begin
  perform zz_j.ok((select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'dpdp__append_event') = 1
    and (select p.pronargs from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'dpdp__append_event') = 7,
    'dpdp__append_event is not one function with seven arguments');
  v_def := pg_get_functiondef('public.dpdp__append_event(text,text,text,text,text,text,text)'::regprocedure);
  v_canon := substring(v_def from 'v_canonical :=.*?v_hash :=');
  perform zz_j.ok(v_canon is not null and position('job' in v_canon) = 0, 'the job id is inside the hashed text');
  v_def := pg_get_functiondef('public.dpdp_ai_link_history(text)'::regprocedure);
  perform zz_j.ok(position('unnest(' in v_def) = 0 and position('position(' in v_def) = 0, 'history still matches on names');
  perform zz_j.ok(position('ev.job_id = any(v_job_ids)' in v_def) > 0, 'history has no job id filter');
  perform zz_j.ok(position('ev.job_id = v_o.id' in pg_get_functiondef('public.dpdp_ai_link_job(text,text)'::regprocedure)) > 0, 'job history has no job id filter');
  if has_function_privilege('authenticated', 'public.dpdp_ai_link_history(text)', 'execute')
     or has_function_privilege('anon', 'public.dpdp_ai_link_job(text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.dpdp__append_event(text,text,text,text,text,text,text)', 'execute')
     or has_function_privilege('anon', 'public.dpdp__ai_event_done_by(text,text,text)', 'execute') then
    raise exception 'ASSERT FAILED: a signed-in or anonymous role can run an AI link or History function';
  end if;
  if not (has_function_privilege('service_role', 'public.dpdp_ai_link_history(text)', 'execute')
          and has_function_privilege('app_runtime', 'public.dpdp_ai_link_job(text,text)', 'execute')) then
    raise exception 'ASSERT FAILED: service_role or app_runtime lost execute';
  end if;
  -- every job writer passes the job id
  perform zz_j.ok((select count(*) from unnest(array[
    'public.dpdp_mark_done(text)', 'public.dpdp_mark_not_applicable(text,text)', 'public.dpdp_set_due_date(text,date)',
    'public.dpdp_assign_person(text,text)', 'public.dpdp_add_note(text,text)', 'public.dpdp_answer_group(text,text)',
    'public.dpdp_confirm_ai_draft(text,text)', 'public.dpdp_ai_link_action(text,text,text,jsonb)', 'public.dpdp_ai_action_undo(text,text)',
    'dpdp.apply_email_action(text,text)']) f
    where position('p_job_id =>' in pg_get_functiondef(f::regprocedure)) > 0) = 10, 'a job writer does not pass the job id');
end $$;

-- Fixture: one organisation, an owner, staff A and B, and jobs that carry no CA / coordinator / Grievance Officer tag.
insert into dpdp.organisation (id, name, slug, product) values ('jh_org', 'Org JH Fixture', 'org-jh-fixture', 'firm');
insert into dpdp.identity (id, primary_email) values ('id_jh_owner', 'jh-owner@fixture.test'), ('id_jh_a', 'jh-a@fixture.test'), ('id_jh_b', 'jh-b@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values
  ('ie_jh_owner', 'id_jh_owner', 'jh-owner@fixture.test', true), ('ie_jh_a', 'id_jh_a', 'jh-a@fixture.test', true), ('ie_jh_b', 'id_jh_b', 'jh-b@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values
  ('m_jh_owner', 'id_jh_owner', 'jh_org', 'owner', 'created', 'active'),
  ('m_jh_a', 'id_jh_a', 'jh_org', 'staff', 'invited', 'active'),
  ('m_jh_b', 'id_jh_b', 'jh_org', 'staff', 'invited', 'active');
select public.dpdp__instantiate_obligations('jh_org', 'id_jh_owner');
update dpdp.obligation set depends_on_obligation_id = null, assigned_person_id = 'id_jh_owner', assigned_staff_group_id = null, state = 'open' where org_id = 'jh_org';
create table zz_j.jobs as
  select o.id, row_number() over (order by o.id) as n
  from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.org_id = 'jh_org' and coalesce(t.role_tag, '') not in ('CAPARTNER', 'CAMGR', 'DPDP coordinator', 'Grievance Officer (responsible for DPDP policy)');
-- job 1: A.  job 2: B.  job 3: owner now, given to B later.  job 4: owner, marked not applicable.  job 5: A, answered by e-mail.  job 6: group of A and B.
update dpdp.obligation set assigned_person_id = 'id_jh_a' where id in (select id from zz_j.jobs where n in (1, 5));
update dpdp.obligation set assigned_person_id = 'id_jh_b' where id = (select id from zz_j.jobs where n = 2);
insert into dpdp.staff_group (id, org_id, label) values ('jh_group', 'jh_org', 'JH group');
insert into dpdp.staff_group_member (id, group_id, membership_id) values ('jh_sgm_a', 'jh_group', 'm_jh_a'), ('jh_sgm_b', 'jh_group', 'm_jh_b');
update dpdp.obligation set assigned_person_id = null, assigned_staff_group_id = 'jh_group', progress_total = 2 where id = (select id from zz_j.jobs where n = 6);
select zz_j.ok((select public.dpdp__viewer_kind('m_jh_a')) = 'staff' and (select public.dpdp__viewer_kind('m_jh_b')) = 'staff', 'fixture: A and B must be staff viewers');

-- Old rows: no job id (written the old six-argument way, as every row was before 0807). One names job 1 in its text; one has an e-mail label.
select public.dpdp__append_event('jh_org', 'id_jh_owner', 'An owner', 'legacy_note', 'Added a note to "' || (select t.name from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id where o.id = (select id from zz_j.jobs where n = 1)) || '"', 'old text');
select public.dpdp__append_event('jh_org', 'id_jh_owner', 'old-owner@fixture.test', 'legacy_mail_label', 'An old entry about nothing in particular');

-- New rows through the real writers.
select zz_j.as_user('jh-owner@fixture.test');
select public.dpdp_set_due_date((select id from zz_j.jobs where n = 1), current_date + 30);
select public.dpdp_add_note((select id from zz_j.jobs where n = 1), 'owner note on job one');
select public.dpdp_set_due_date((select id from zz_j.jobs where n = 2), current_date + 30);
select public.dpdp_add_note((select id from zz_j.jobs where n = 2), 'owner note on job two, call someone@fixture.test');
select public.dpdp_assign_person((select id from zz_j.jobs where n = 3), 'jh-b@fixture.test');
select public.dpdp_mark_not_applicable((select id from zz_j.jobs where n = 4), 'not used here');
-- an entry on job 1 that carries an e-mail label, with the job id (an old-style label, new-style link)
select public.dpdp__append_event('jh_org', 'id_jh_owner', 'old-owner@fixture.test', 'labelled_with_mail', 'Something was done on job one', null, (select id from zz_j.jobs where n = 1));
-- the owner's work link: a note by AI link, then undone
insert into zz_j.tok select 'owner', public.dpdp_ai_link_create(1, false, 7, null, 'jh_org') ->> 'token';
select r as jh_action from public.dpdp_ai_link_action((select token from zz_j.tok where who = 'owner'), 'NOTE', (select id from zz_j.jobs where n = 1), '{"text": "note by the AI link"}'::jsonb) r \gset
select public.dpdp_ai_action_undo(:'jh_action'::jsonb ->> 'actionId', :'jh_action'::jsonb ->> 'undoToken');
-- the e-mail button: answered once, then pressed again (a refused row)
insert into dpdp.email_action_token (obligation_id, membership_id, identity_id, action, token_hash, expires_at)
  values ((select id from zz_j.jobs where n = 5), 'm_jh_a', 'id_jh_a', 'done', dpdp.email_token_hash('jh-answer'), now() + interval '1 day');
select zz_j.as_user('');
select dpdp.apply_email_action('jh-answer', 'done');
select dpdp.apply_email_action('jh-answer', 'done');
-- B answers the group job
select zz_j.as_user('jh-b@fixture.test');
select public.dpdp_answer_group((select id from zz_j.jobs where n = 6), 'done');

-- Every row the job writers wrote carries a job id.
do $$
begin
  perform zz_j.ok(not exists (select 1 from dpdp.event e where e.org_id = 'jh_org'
    and e.kind in ('obligation_due_changed', 'obligation_note_added', 'obligation_assigned', 'obligation_not_my_job', 'ai_action_applied',
                   'ai_action_undone', 'task_answered', 'task_answer_refused', 'obligation_accepted')
    and e.summary not like '% jobs opened from library%'   -- the one bulk row, not about a single job
    and e.job_id is null), 'a job writer wrote a row without a job id');
  perform zz_j.ok((select count(*) from dpdp.event e where e.org_id = 'jh_org' and e.kind = 'task_answer_refused' and e.job_id = (select id from zz_j.jobs where n = 5)) >= 1,
    'the spent e-mail link wrote no row with the job id');
  perform zz_j.ok((select count(*) from dpdp.event e where e.org_id = 'jh_org' and e.kind in ('legacy_note', 'legacy_mail_label') and e.job_id is not null) = 0, 'old rows were given a job id');
  -- the chain still checks out, with and without job ids
  perform zz_j.ok((dpdp.icp_chain_check('jh_org') ->> 'intact')::boolean, 'the hash chain is broken');
end $$;

-- Staff A reads. (A holds jobs 1 and 5, and the group job 6.)
select zz_j.as_user('jh-a@fixture.test');
insert into zz_j.tok select 'a', public.dpdp_ai_link_create(0, false, 7, null, 'jh_org') ->> 'token';
create table zz_j.a_open as select jsonb_array_elements(public.dpdp_ai_link_history((select token from zz_j.tok where who = 'a'))) as e;
do $$
declare
  j1 text := (select id from zz_j.jobs where n = 1);
  j2 text := (select id from zz_j.jobs where n = 2);
  j6 text := (select id from zz_j.jobs where n = 6);
  v_name1 text := (select t.name from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id where o.id = (select id from zz_j.jobs where n = 1));
begin
  -- sees what the OWNER wrote on its own job
  perform zz_j.ok(exists (select 1 from zz_j.a_open where e ->> 'kind' = 'obligation_note_added' and e ->> 'jobId' = j1 and e ->> 'detail' = 'owner note on job one'), 'A does not see the owner note on A''s own job');
  perform zz_j.ok(exists (select 1 from zz_j.a_open where e ->> 'kind' = 'obligation_due_changed' and e ->> 'jobId' = j1), 'A does not see the due-date entry on A''s own job');
  perform zz_j.ok(exists (select 1 from zz_j.a_open where e ->> 'kind' = 'ai_action_applied' and e ->> 'jobId' = j1), 'A does not see the AI link entry on A''s own job');
  -- sees B's answer on the group job A is in
  perform zz_j.ok(exists (select 1 from zz_j.a_open where e ->> 'kind' = 'task_answered' and e ->> 'jobId' = j6), 'A does not see a group member''s answer on the group job');
  -- nothing on another person's job
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'jobId' = j2), 'A sees an entry on B''s job');
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'detail' like '%job two%'), 'A sees the note text of B''s job');
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'kind' = 'obligation_assigned'), 'A sees the assignment of a job A does not hold');
  -- an entry that only mentions A's own job by name, and old rows with no job id, are not shown
  perform zz_j.ok(position('"' || v_name1 || '"' in (select string_agg(e ->> 'summary', ' ') from zz_j.a_open)) > 0, 'fixture: A should see summaries naming job one');
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'kind' in ('legacy_note', 'legacy_mail_label')), 'A sees an old row with no job id');
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'jobId' is null), 'A sees an entry with no job id');
  -- every entry says who did it (never an e-mail) and the job is open
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where coalesce(e ->> 'doneBy', '') = '' or position('@' in e ->> 'doneBy') > 0), 'doneBy is empty or an e-mail');
  perform zz_j.ok(not exists (select 1 from zz_j.a_open where e ->> 'jobId' in (j1, j6) and e ->> 'jobState' <> 'open'), 'a job is not shown as open while open');
  perform zz_j.ok(exists (select 1 from zz_j.a_open where e ->> 'jobId' = (select id from zz_j.jobs where n = 5) and e ->> 'jobState' = 'closed'), 'the e-mail-answered job is not shown as closed');
  perform zz_j.ok((select e ->> 'doneBy' from zz_j.a_open where e ->> 'kind' = 'labelled_with_mail') = 'An owner', 'an e-mail label did not turn into the role label');
  perform zz_j.ok((select e ->> 'actorLabel' from zz_j.a_open where e ->> 'kind' = 'labelled_with_mail') like '%@%', 'fixture: hide e-mails is off, the label stays as written');
end $$;

-- The job detail: owner-written entries on A's job are there; B's job is refused; the name-only old row is not there.
do $$
declare
  v_tok text := (select token from zz_j.tok where who = 'a');
  v_job jsonb;
  v_name1 text := (select t.name from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id where o.id = (select id from zz_j.jobs where n = 1));
begin
  v_job := public.dpdp_ai_link_job(v_tok, (select id from zz_j.jobs where n = 1));
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_job -> 'history') h where h ->> 'detail' = 'owner note on job one' and h ->> 'jobState' = 'open'), 'the job detail lacks the owner note or the open state');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_job -> 'history') h where h ->> 'kind' = 'legacy_note'), 'the job detail shows the name-only old row to staff');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_job -> 'history') h where coalesce(h ->> 'doneBy', '') = '' or position('@' in h ->> 'doneBy') > 0), 'the job detail doneBy is empty or an e-mail');
  begin
    perform public.dpdp_ai_link_job(v_tok, (select id from zz_j.jobs where n = 2));
    raise exception 'ASSERT FAILED: A could open B''s job';
  exception when sqlstate 'P0002' then null;
  end;
end $$;

-- A closes job 1: the same entries now say closed.
select public.dpdp_mark_done((select id from zz_j.jobs where n = 1));
do $$
declare
  v_tok text := (select token from zz_j.tok where who = 'a');
  v_rows jsonb := public.dpdp_ai_link_history((select token from zz_j.tok where who = 'a'));
begin
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'jobId' = (select id from zz_j.jobs where n = 1) and h ->> 'kind' = 'obligation_accepted' and h ->> 'jobState' = 'closed'),
    'the closing entry is not shown as closed');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'jobId' = (select id from zz_j.jobs where n = 1) and h ->> 'jobState' <> 'closed'), 'an entry on the closed job is not shown as closed');
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(public.dpdp_ai_link_job(v_tok, (select id from zz_j.jobs where n = 1)) -> 'history') h where h ->> 'jobState' = 'closed'), 'the job detail does not say closed');
end $$;

-- Staff B with "hide e-mails" on: the e-mail typed in a note is masked, and doneBy is still a role.
select zz_j.as_user('jh-b@fixture.test');
insert into zz_j.tok select 'b', public.dpdp_ai_link_create(0, true, 7, null, 'jh_org') ->> 'token';
do $$
declare
  v_rows jsonb := public.dpdp_ai_link_history((select token from zz_j.tok where who = 'b'));
begin
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'detail' like '%[email hidden]%'), 'B: the e-mail in the note was not masked');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_rows) h where (coalesce(h ->> 'summary', '') || coalesce(h ->> 'detail', '') || coalesce(h ->> 'actorLabel', '') || coalesce(h ->> 'doneBy', '')) like '%@%'), 'B sees an e-mail address');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'jobId' = (select id from zz_j.jobs where n = 1)), 'B sees an entry on A''s job');
  -- B now holds job 3 (given by the owner): that entry is B's, and the group answer is B's too
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'kind' = 'obligation_assigned' and h ->> 'jobId' = (select id from zz_j.jobs where n = 3)), 'B does not see the assignment of B''s job');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'kind' in ('legacy_note', 'legacy_mail_label')), 'B sees an old row with no job id');
end $$;

-- A second link for A with "hide e-mails" on: the old e-mail label is masked in actorLabel, doneBy is the role.
select zz_j.as_user('jh-a@fixture.test');
insert into zz_j.tok select 'a_hide', public.dpdp_ai_link_create(0, true, 7, null, 'jh_org') ->> 'token';
do $$
declare
  v_rows jsonb := public.dpdp_ai_link_history((select token from zz_j.tok where who = 'a_hide'));
begin
  perform zz_j.ok((select h ->> 'actorLabel' from jsonb_array_elements(v_rows) h where h ->> 'kind' = 'labelled_with_mail') = '[email hidden]', 'the old e-mail label was not masked');
  perform zz_j.ok((select h ->> 'doneBy' from jsonb_array_elements(v_rows) h where h ->> 'kind' = 'labelled_with_mail') = 'An owner', 'doneBy is not the role label');
end $$;

-- The owner's link (organiser level) is unchanged: it sees old rows with no job id, other people's jobs, and the name match in the job detail.
do $$
declare
  v_tok text := (select token from zz_j.tok where who = 'owner');
  v_rows jsonb := public.dpdp_ai_link_history((select token from zz_j.tok where who = 'owner'));
  v_job jsonb := public.dpdp_ai_link_job((select token from zz_j.tok where who = 'owner'), (select id from zz_j.jobs where n = 1));
begin
  perform zz_j.ok(jsonb_array_length(v_rows) = least(500, (select count(*) from dpdp.event where org_id = 'jh_org')), 'the owner link does not see the whole history');
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'kind' = 'legacy_note' and h ->> 'jobId' is null), 'the owner link lost an old row with no job id');
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_rows) h where h ->> 'jobId' = (select id from zz_j.jobs where n = 2)), 'the owner link lost an entry on another person''s job');
  perform zz_j.ok(exists (select 1 from jsonb_array_elements(v_job -> 'history') h where h ->> 'kind' = 'legacy_note'), 'the owner job detail lost the name match');
  perform zz_j.ok(not exists (select 1 from jsonb_array_elements(v_rows) h where coalesce(h ->> 'doneBy', '') = '' or position('@' in h ->> 'doneBy') > 0), 'the owner link doneBy is empty or an e-mail');
end $$;

-- The chain still checks out after all of it.
do $$
begin
  perform zz_j.ok((dpdp.icp_chain_check('jh_org') ->> 'intact')::boolean, 'the hash chain is broken at the end');
end $$;
drop schema zz_j cascade;
