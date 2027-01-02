-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261230-001   Date: 2026-12-30
-- Migration 0807. Apply AFTER 0805. (0806 is not used: PR 111 is superseded and must not be applied.)
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: align the AI work link's history with the owner's rule: staff see the entries on their own part, whoever wrote them,
-- with whether the job is open or closed and who did it. Nothing about other people's jobs.
--
-- What it does
--   1. dpdp.event gets a nullable column job_id (text, no foreign key) and an index. It holds the id of the job (dpdp.obligation.id)
--      an entry is about. Old rows keep job_id null. There is NO backfill and no matching of names in text.
--   2. dpdp__append_event gets an optional last parameter p_job_id (default null). The old six-argument function is dropped and
--      the seven-argument one replaces it, so every existing caller (six arguments) keeps working and means "no job".
--      The body is the 0761 body (one writer at a time per organisation, 1 ms tie-break) plus the job id on the insert.
--   3. Every function that writes an entry about a job now passes that job's id: dpdp_mark_done, dpdp_mark_not_applicable,
--      dpdp_set_due_date, dpdp_assign_person, dpdp_add_note, dpdp_answer_group, dpdp_confirm_ai_draft, dpdp_ai_link_action,
--      dpdp_ai_action_undo and dpdp.apply_email_action (five entries). Bodies are the 0771 bodies; only the History calls changed.
--      Not changed on purpose (no single job): dpdp__instantiate_obligations ("N jobs opened"), dpdp_icp_apply_rules and
--      dpdp_complete_owner_first_visit (areas, not one job), and every non-job writer (billing, register, consent, invites...).
--   4. dpdp_ai_link_job and dpdp_ai_link_history (bases: 0610; not redefined by any later migration):
--        staff and parent links: only entries whose job_id is a job the person holds (given to them, or a group job they are in,
--        the same rows dpdp__ai_link_job_rows returns), written by anyone. Entries with no job id are NOT shown. No name matching.
--        organiser, host, admin and SPOC links: the same rows as before, including old entries with no job id. The job detail
--        also shows entries that carry this job's id.
--      Every returned entry gets: doneBy (who did it, never an e-mail), jobId, and jobState ('open', 'closed' or 'not applicable',
--      the job's state now); the history list also gets jobName.
--   5. dpdp__ai_event_done_by (new, internal): the 'who did it' label. The role label on the entry ('An owner', 'A member', ...);
--      an old entry whose label is an e-mail address shows 'An owner' or 'A member' from the person's membership instead.
--      No person's name is shown: the database holds no display name for members (dpdp.identity has only the e-mail address).
--
-- Hash chain: job_id is NOT part of the hashed text, for old rows and new rows alike. The hash, the canonical text and the chain
-- check (dpdp.icp_chain_check) are unchanged, so every existing row still verifies and new rows verify the same way. The cost:
-- the job id is not tamper-evident by the hash. The table stays append-only for the app roles (0770).
--
-- Rollback: db/pending-migrations/down/0807_dpdp_ai_link_job_history.down.sql (restores the earlier bodies and drops the column,
-- which discards the stored job ids).
-- Safe to run again (the column and index use if not exists; functions are replaced).
\set ON_ERROR_STOP on
begin;
set local lock_timeout = '5s';

-- 1. The column and its index. Plain index (not concurrent) because this runs in one transaction; the table is small.
alter table dpdp.event add column if not exists job_id text;
create index if not exists dpdp_event_job_idx on dpdp.event (org_id, job_id, occurred_at desc) where job_id is not null;

-- 2. dpdp__append_event with the optional job id. The old six-argument version is dropped first: with both present, a call with
-- six arguments would be ambiguous.
drop function if exists public.dpdp__append_event(text, text, text, text, text, text);
create or replace function public.dpdp__append_event(
  p_org_id text, p_actor_identity_id text, p_actor_label text, p_kind text, p_summary text, p_detail text default null, p_job_id text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_prev_ts timestamp;
  v_ts timestamp;
  v_canonical text;
  v_hash text;
begin
  -- Held until the end of the calling transaction: the next writer for this organisation waits here, then reads the head this one wrote.
  perform pg_advisory_xact_lock(hashtextextended('dpdp.event:' || coalesce(p_org_id, ''), 0));

  select e.hash, e.occurred_at into v_prev, v_prev_ts
  from dpdp.event e
  where e.org_id = p_org_id
  order by e.occurred_at desc
  limit 1;

  v_ts := date_trunc('milliseconds', (clock_timestamp() at time zone 'UTC'));
  if v_prev_ts is not null and v_ts <= v_prev_ts then
    v_ts := v_prev_ts + interval '1 millisecond';
  end if;

  v_canonical := '{"actorLabel":' || to_json(p_actor_label)::text
    || ',"detail":'     || coalesce(to_json(p_detail)::text, 'null')
    || ',"kind":'       || to_json(p_kind)::text
    || ',"occurredAt":' || to_json(to_char(v_ts, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text
    || ',"orgId":'      || to_json(p_org_id)::text
    || ',"prevHash":'   || coalesce(to_json(v_prev)::text, 'null')
    || ',"summary":'    || to_json(p_summary)::text
    || '}';
  v_hash := encode(sha256(convert_to(coalesce(v_prev, '') || v_canonical, 'UTF8')), 'hex');

  -- job_id is stored beside the row but is NOT part of the hashed text above (see the header of 0807), so the existing chain check is unaffected.
  insert into dpdp.event (id, org_id, actor_identity_id, actor_label, kind, summary, detail, occurred_at, prev_hash, hash, job_id)
  values (replace(gen_random_uuid()::text, '-', ''), p_org_id, p_actor_identity_id, p_actor_label, p_kind, p_summary, p_detail, v_ts, v_prev, v_hash, p_job_id);
end
$$;
revoke all on function public.dpdp__append_event(text, text, text, text, text, text, text) from public, anon, authenticated;

-- 3. The writers that touch a job.

-- dpdp.apply_email_action: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function dpdp.apply_email_action(p_token text, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t dpdp.email_action_token;
  v_m dpdp.membership;
  v_o dpdp.obligation;
  v_email text;
  v_label text;
  v_name text;
  v_dep_state text;
  v_now timestamptz := now();
  v_answered int;
  v_all boolean;
begin
  if p_answer is null or p_answer not in ('done', 'cannot', 'never_had_any') then
    return jsonb_build_object('ok', false, 'reason', 'That is not an answer this link can record.');
  end if;
  select t.* into v_t from dpdp.email_action_token t where t.token_hash = dpdp.email_token_hash(p_token);
  if v_t.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid.');
  end if;
  select m.* into v_m from dpdp.membership m where m.id = v_t.membership_id;
  select o.* into v_o from dpdp.obligation o where o.id = v_t.obligation_id;
  if v_m.id is null or v_o.id is null or v_m.org_id <> v_o.org_id then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid.');
  end if;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_t.identity_id;
  v_label := 'A person on a link';
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;

  if v_t.used_at is not null then
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'task_answer_refused',
      'A spent email link was pressed again', 'job ' || v_o.id || ', answer ' || v_t.action, p_job_id => v_o.id);
    return jsonb_build_object('ok', false, 'reason', 'This link has already been used. Nothing has changed.');
  end if;
  if v_t.expires_at < v_now then
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'task_answer_refused',
      'An expired email link was pressed', 'job ' || v_o.id || ', answer ' || v_t.action, p_job_id => v_o.id);
    return jsonb_build_object('ok', false, 'reason', 'This link has expired. Ask for a new one.');
  end if;
  if v_m.state <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'This link no longer works — you are not an active member of this organisation.');
  end if;
  if v_t.action <> p_answer then
    return jsonb_build_object('ok', false, 'reason', 'This link does not match that answer.');
  end if;
  if v_o.state in ('closed', 'submitted', 'not_applicable') then
    update dpdp.email_action_token set used_at = v_now where id = v_t.id;
    return jsonb_build_object('ok', false, 'reason', 'This job is already marked done. Nothing has changed.');
  end if;
  if v_o.assigned_staff_group_id is not null then
    if not exists (
      select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
    ) then
      return jsonb_build_object('ok', false, 'reason', 'You aren''t a member of the group this job is assigned to');
    end if;
  else
    if p_answer = 'never_had_any' then
      return jsonb_build_object('ok', false, 'reason', 'That answer is only for group jobs.');
    end if;
    if v_o.assigned_person_id is distinct from v_m.identity_id and v_m.level <> 'owner' then
      return jsonb_build_object('ok', false, 'reason', 'Not your job');
    end if;
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      return jsonb_build_object('ok', false, 'reason', 'Waiting — the step before this one isn''t done yet');
    end if;
  end if;

  -- Every check passed: spend the token, then write exactly what the
  -- in-app path writes.
  update dpdp.email_action_token set used_at = v_now where id = v_t.id;

  if v_o.assigned_staff_group_id is not null then
    insert into dpdp.obligation_group_answer (id, obligation_id, membership_id, answer, answered_at)
    values (replace(gen_random_uuid()::text, '-', ''), v_o.id, v_m.id, p_answer::dpdp.group_answer, (v_now at time zone 'UTC'))
    on conflict (obligation_id, membership_id) do update set answer = excluded.answer, answered_at = excluded.answered_at;
    select count(*)::int into v_answered from dpdp.obligation_group_answer ga where ga.obligation_id = v_o.id;
    v_all := v_answered >= v_o.progress_total;
    update dpdp.obligation
    set progress_done = v_answered,
        state = case when v_all then 'closed' else state end,
        closed_at = case when v_all then (v_now at time zone 'UTC') else closed_at end,
        closed_by = case when v_all then v_t.identity_id else closed_by end
    where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label,
      case when p_answer = 'cannot' then 'task_answer_refused' else 'task_answered' end,
      v_label || ' answered "' || case p_answer when 'done' then 'Done' when 'never_had_any' then 'Doesn''t apply to me' else 'I can''t' end
        || '" for "' || coalesce(v_name, 'a job') || '" (' || v_answered || ' of ' || v_o.progress_total || ')', p_job_id => v_o.id);
  elsif p_answer = 'done' then
    update dpdp.obligation
    set state = 'closed', progress_done = progress_total, closed_at = (v_now at time zone 'UTC'), closed_by = v_t.identity_id
    where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'obligation_accepted',
      'Said Yes to "' || coalesce(v_name, 'a job') || '"', p_job_id => v_o.id);
  else
    update dpdp.obligation set state = 'stuck' where id = v_o.id;
    perform public.dpdp__append_event(v_o.org_id, v_t.identity_id, v_label, 'obligation_stuck',
      'Said they are stuck', 'Pressed "I can''t" on the Monday email for "' || coalesce(v_name, 'a job') || '"', p_job_id => v_o.id);
  end if;

  return jsonb_build_object('ok', true, 'obligationId', v_o.id, 'answer', p_answer, 'what', v_name);
end
$$;

-- public.dpdp_add_note: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_add_note(p_obligation_id text, p_text text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_text text := btrim(coalesce(p_text, ''), E' \t\r\n');
  v_name text;
  v_kind text;
  v_sees boolean;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  -- The page's own visibility rule (dpdp__ai_link_job_rows / dpdp_my_page): owner, coordinator, Grievance Officer and CA see the whole
  -- organisation; a staff member or parent sees the jobs given to them and the group jobs they are in. Anything else is "not found".
  v_kind := public.dpdp__viewer_kind(v_m.id);
  -- coalesce: an unassigned job has a null assigned_person_id, and `false or null or false` is null, which `if not` would treat as "no refusal".
  v_sees := coalesce(v_kind not in ('staff', 'parent'), false)
    or coalesce(v_o.assigned_person_id = v_identity, false)
    or coalesce(v_o.assigned_staff_group_id is not null and exists (
      select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
    ), false);
  if not v_sees then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_text = '' then
    raise exception 'A note needs some words' using errcode = '22023';
  end if;
  if length(v_text) > 1000 then
    raise exception 'A note can be 1000 characters at most' using errcode = '22023';
  end if;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_note_added', 'Added a note to "' || coalesce(v_name, 'a job') || '"', v_text, p_job_id => v_o.id);
  return jsonb_build_object('ok', true);
end
$$;

-- public.dpdp_ai_action_undo: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_ai_action_undo(p_action_id text, p_undo_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_a dpdp.ai_action;
  v_m dpdp.membership;
  v_email text;
  v_name text;
  v_what text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select a.* into v_a from dpdp.ai_action a where a.id = p_action_id;
  if v_a.id is null
     or v_a.undo_token_hash is null
     or v_a.undo_token_hash <> encode(sha256(convert_to(left(coalesce(p_undo_token, ''), 256), 'UTF8')), 'hex') then
    raise exception 'This undo link is not valid' using errcode = '42501';
  end if;
  v_m := public.dpdp__caller_membership(v_a.org_id);
  if v_m.id is null or (v_m.id <> v_a.membership_id and v_m.level <> 'owner') then
    raise exception 'Only the person whose AI assistant made this change (or the owner) can undo it' using errcode = '42501';
  end if;
  if v_a.undone_at is not null then
    raise exception 'This change was already undone' using errcode = 'P0001';
  end if;
  if v_a.undoable_until <= v_now then
    raise exception 'This change can no longer be undone -- the 24 hours have passed' using errcode = 'P0001';
  end if;

  select t.name into v_name
  from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id
  where o.id = v_a.obligation_id;
  v_name := coalesce(v_name, 'a job');

  case v_a.verb
    when 'NOTE' then
      v_what := 'withdrew the note on "' || v_name || '"';
    when 'SET_DUE' then
      update dpdp.obligation set due_on = (v_a.previous ->> 'dueOn')::date where id = v_a.obligation_id;
      v_what := 'put "' || v_name || '" back to due on ' || (v_a.previous ->> 'dueOn');
    when 'ASSIGN' then
      update dpdp.obligation
      set assigned_person_id = nullif(v_a.previous ->> 'assignedPersonId', ''), state = coalesce(v_a.previous ->> 'state', state)
      where id = v_a.obligation_id;
      v_what := 'gave "' || v_name || '" back to ' || coalesce(v_a.previous ->> 'assignedEmail', 'nobody');
    when 'MARK_NA' then
      update dpdp.obligation
      set state = coalesce(v_a.previous ->> 'state', 'open'), na_reason = nullif(v_a.previous ->> 'naReason', '')
      where id = v_a.obligation_id;
      v_what := 'un-marked "' || v_name || '" (it applies again)';
    else
      raise exception 'Unknown verb' using errcode = '22023';
  end case;

  update dpdp.ai_action set undone_at = v_now where id = v_a.id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  perform public.dpdp__append_event(
    v_a.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_action_undone',
    'by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' -- undid an AI assistant change: ' || case when v_a.verb = 'ASSIGN' then 'gave "' || v_name || '" back' else v_what end,
    p_job_id => v_a.obligation_id
  );
  return jsonb_build_object('ok', true, 'verb', v_a.verb, 'jobId', v_a.obligation_id);
end
$$;

-- public.dpdp_ai_link_action: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
CREATE OR REPLACE FUNCTION public.dpdp_ai_link_action(p_token text, p_verb text, p_job_id text, p_value jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_verb text := upper(trim(coalesce(p_verb, '')));
  v_value jsonb := coalesce(p_value, '{}'::jsonb);
  v_row dpdp.ai_job_row;
  v_o dpdp.obligation;
  v_name text;
  v_target_email text;
  v_target_identity text;
  v_prev_email text;
  v_previous jsonb;
  v_what text;
  v_detail text;
  v_undo text;
  v_undo_hash text;
  v_id text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_l := public.dpdp__ai_link_for_token(p_token);

  if v_verb = any(public.dpdp__ai_level2_verbs()) then
    raise exception '% has legal weight -- an AI link can never do it directly, at any level. POST /drafts instead: the person confirms it in their own browser.', v_verb
      using errcode = '42501';
  end if;
  if v_verb <> all(public.dpdp__ai_level1_verbs()) then
    raise exception '"%" is not an action. Level 1 actions are NOTE, SET_DUE, ASSIGN and MARK_NA.', coalesce(p_verb, '') using errcode = '22023';
  end if;
  if v_l.authority_level <> 1 then
    raise exception 'This link is read-only (Level 0). Ask the person to make a Level 1 link, or send a draft (POST /drafts) for them to confirm.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_value) <> 'object' then
    raise exception 'value must be a JSON object' using errcode = '22023';
  end if;
  if length(v_value::text) > 4000 then
    raise exception 'value is too long (4000 characters at most)' using errcode = '22023';
  end if;

  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;

  if p_job_id is null then
    raise exception 'job_id is required -- use an id from GET /jobs' using errcode = '22023';
  end if;
  select r.* into v_row from public.dpdp__ai_link_job_rows(v_l) r where r.id = p_job_id;
  if v_row.id is null then
    raise exception 'That job does not exist, or is not one this link can see' using errcode = '22023';
  end if;
  select o.* into v_o from dpdp.obligation o where o.id = v_row.id;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  v_name := coalesce(v_name, 'a job');

  case v_verb
    when 'NOTE' then
      if trim(coalesce(v_value ->> 'text', '')) = '' then
        raise exception 'NOTE needs value.text' using errcode = '22023';
      end if;
      if length(v_value ->> 'text') > 1000 then
        raise exception 'NOTE text is too long (1000 characters at most)' using errcode = '22023';
      end if;
      v_previous := '{}'::jsonb;
      v_what := 'added a note to "' || v_name || '"';
      v_detail := left(v_value ->> 'text', 1000);

    when 'SET_DUE' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can change when a job is due' using errcode = '42501';
      end if;
      if coalesce(v_value ->> 'dueOn', '') !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'SET_DUE needs value.dueOn as a date, YYYY-MM-DD' using errcode = '22023';
      end if;
      begin
        perform (v_value ->> 'dueOn')::date;
      exception when others then
        raise exception 'SET_DUE needs value.dueOn as a real date, YYYY-MM-DD' using errcode = '22023';
      end;
      -- 0664: a link that the Monday email carried (label 'Monday email') was never chosen by the person, so it gets tighter limits.
      if v_l.label = 'Monday email'
         and ((v_value ->> 'dueOn')::date < (v_now::date - 30) or (v_value ->> 'dueOn')::date > (v_now::date + 400)) then
        raise exception 'A link sent by email can only move a due date to between 30 days ago and 400 days ahead. Send a draft (POST /drafts) for anything else.' using errcode = '22023';
      end if;
      if v_o.state in ('closed', 'submitted', 'not_applicable') then
        raise exception 'That job is already % -- its due date cannot change', replace(v_o.state, '_', ' ') using errcode = 'P0001';
      end if;
      v_previous := jsonb_build_object('dueOn', to_char(v_o.due_on, 'YYYY-MM-DD'));
      update dpdp.obligation set due_on = (v_value ->> 'dueOn')::date where id = v_o.id;
      v_what := 'set "' || v_name || '" due on ' || (v_value ->> 'dueOn') || ' (was ' || to_char(v_o.due_on, 'YYYY-MM-DD') || ')';

    when 'ASSIGN' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can give a job to someone' using errcode = '42501';
      end if;
      if v_o.assigned_staff_group_id is not null then
        raise exception 'That job belongs to a group -- it cannot be given to one person from an AI link' using errcode = '22023';
      end if;
      if v_o.state in ('closed', 'submitted') then
        raise exception 'That job is already done -- it cannot be given to someone else' using errcode = 'P0001';
      end if;
      if v_o.state = 'not_applicable' then
        raise exception 'That job is marked not applicable -- it cannot be given to someone' using errcode = 'P0001';
      end if;
      v_target_email := lower(trim(coalesce(v_value ->> 'email', '')));
      if position('@' in v_target_email) = 0 then
        raise exception 'ASSIGN needs value.email -- the email of an existing member of this organisation' using errcode = '22023';
      end if;
      select m2.identity_id into v_target_identity
      from dpdp.membership m2
      join dpdp.identity_email ie on ie.identity_id = m2.identity_id
      where m2.org_id = v_m.org_id and m2.state = 'active' and lower(ie.email) = v_target_email
      order by ie.is_primary desc
      limit 1;
      if v_target_identity is null then
        raise exception '% is not a member of this organisation. An AI link can only give a job to an existing member -- to add someone, POST /drafts with ADD_PERSON for the owner to confirm.', v_target_email
          using errcode = '22023';
      end if;
      select i.primary_email into v_prev_email from dpdp.identity i where i.id = v_o.assigned_person_id;
      v_previous := jsonb_build_object('assignedPersonId', v_o.assigned_person_id, 'assignedEmail', v_prev_email, 'state', v_o.state);
      update dpdp.obligation set assigned_person_id = v_target_identity, state = 'open' where id = v_o.id;
      v_what := 'gave "' || v_name || '" to ' || v_target_email || case when v_prev_email is not null then ' (was ' || v_prev_email || ')' else '' end;

    when 'MARK_NA' then
      if v_o.assigned_person_id is distinct from v_m.identity_id and v_m.level <> 'owner' then
        raise exception 'Not your job -- only the owner or the person it is assigned to can mark it not applicable' using errcode = '42501';
      end if;
      if trim(coalesce(v_value ->> 'reason', '')) = '' then
        raise exception 'Marking something not applicable needs a written reason.' using errcode = '22023';
      end if;
      if length(v_value ->> 'reason') > 1000 then
        raise exception 'MARK_NA reason is too long (1000 characters at most)' using errcode = '22023';
      end if;
      -- 0664: same reason. A job required by today's law leaves the escalation ladder only when the person confirms it.
      if v_l.label = 'Monday email' and v_row."requiredToday" then
        raise exception 'This job is required by today''s law, so marking it not applicable needs the person''s own confirmation. A link sent by email can only draft it: POST /drafts with MARK_NA.' using errcode = '42501';
      end if;
      if v_o.state = 'not_applicable' then
        raise exception 'That job is already marked not applicable' using errcode = 'P0001';
      end if;
      v_previous := jsonb_build_object('state', v_o.state, 'naReason', v_o.na_reason);
      update dpdp.obligation set state = 'not_applicable', na_reason = left(trim(v_value ->> 'reason'), 1000) where id = v_o.id;
      v_what := 'marked "' || v_name || '" as not applicable';
      v_detail := left(trim(v_value ->> 'reason'), 1000);

    else
      raise exception 'Unknown verb' using errcode = '22023';
  end case;

  v_undo := encode(extensions.gen_random_bytes(32), 'hex');
  v_undo_hash := encode(sha256(convert_to(v_undo, 'UTF8')), 'hex');
  v_id := replace(gen_random_uuid()::text, '-', '');
  insert into dpdp.ai_action (id, link_id, membership_id, org_id, verb, obligation_id, value, previous, applied_at, undoable_until, undo_token_hash)
  values (v_id, v_l.id, v_m.id, v_m.org_id, v_verb, v_o.id, v_value, v_previous, v_now, v_now + interval '24 hours', v_undo_hash);

  perform public.dpdp__append_event(
    v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_action_applied',
    'by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' via AI assistant -- ' || case when v_verb = 'ASSIGN' then 'gave "' || v_name || '" to a person' else v_what end,
    v_detail,
    p_job_id => v_o.id
  );

  return jsonb_build_object(
    'actionId', v_id,
    'verb', v_verb,
    'jobId', v_o.id,
    'appliedAt', to_char(v_now, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoableUntil', to_char(v_now + interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoToken', v_undo,
    'recorded', 'by ' || v_email || ' via AI assistant -- ' || v_what
  );
end
$function$;

-- public.dpdp_answer_group: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_answer_group(p_obligation_id text, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_dep_state text;
  v_name text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_answered int;
  v_all boolean;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if p_answer is null or p_answer not in ('done', 'never_had_any', 'cannot') then
    raise exception 'That is not an answer this job can record.' using errcode = '22023';
  end if;
  if v_o.assigned_staff_group_id is null then
    raise exception 'This job isn''t assigned to a group' using errcode = 'P0001';
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      raise exception 'Waiting — the step before this one isn''t done yet' using errcode = 'P0001';
    end if;
  end if;
  if not exists (
    select 1 from dpdp.staff_group_member sgm where sgm.group_id = v_o.assigned_staff_group_id and sgm.membership_id = v_m.id
  ) then
    raise exception 'You aren''t a member of the group this job is assigned to' using errcode = '42501';
  end if;

  insert into dpdp.obligation_group_answer (id, obligation_id, membership_id, answer, answered_at)
  values (replace(gen_random_uuid()::text, '-', ''), v_o.id, v_m.id, p_answer::dpdp.group_answer, v_now)
  on conflict (obligation_id, membership_id) do update set answer = excluded.answer, answered_at = excluded.answered_at;

  select count(*)::int into v_answered from dpdp.obligation_group_answer ga where ga.obligation_id = v_o.id;
  v_all := v_answered >= v_o.progress_total;
  update dpdp.obligation
  set progress_done = v_answered,
      state = case when v_all then 'closed' else state end,
      closed_at = case when v_all then v_now else closed_at end,
      closed_by = case when v_all then v_identity else closed_by end
  where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end,
    case when p_answer = 'cannot' then 'task_answer_refused' else 'task_answered' end,
    case when v_m.level = 'owner' then 'An owner' else 'A member' end || ' answered "' || case p_answer when 'done' then 'Done' when 'never_had_any' then 'Doesn''t apply to me' else 'I can''t' end
      || '" for "' || coalesce(v_name, 'a job') || '" (' || v_answered || ' of ' || v_o.progress_total || ')', p_job_id => v_o.id);
  return jsonb_build_object('ok', true, 'answered', v_answered, 'total', v_o.progress_total, 'closed', v_all);
end
$$;

-- public.dpdp_assign_person: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_assign_person(p_obligation_id text, p_email text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_addr text := lower(trim(coalesce(p_email, '')));
  v_person text;
  v_name text;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id for update;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_m.level <> 'owner' then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  if v_addr = '' then
    raise exception 'An email address is required' using errcode = '22023';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if v_o.state = 'not_applicable' then
    raise exception 'Doesn''t apply' using errcode = 'P0001';
  end if;

  v_person := public.dpdp__find_or_create_identity(v_addr);
  perform public.dpdp__find_or_create_membership(v_o.org_id, v_person);
  update dpdp.obligation set assigned_person_id = v_person, state = 'open' where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, 'An owner', 'obligation_assigned', 'Assigned "' || coalesce(v_name, 'a job') || '" to a person', p_job_id => v_o.id);
  return jsonb_build_object('ok', true);
end
$$;

-- public.dpdp_confirm_ai_draft: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_confirm_ai_draft(p_draft_id text, p_confirm_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_d dpdp.ai_draft;
  v_m dpdp.membership;
  v_email text;
  v_o dpdp.obligation;
  v_name text;
  v_target_email text;
  v_target_identity text;
  v_what text;
  v_detail text;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  select d.* into v_d from dpdp.ai_draft d where d.id = p_draft_id;
  if v_d.id is null or v_d.confirm_token_hash <> encode(sha256(convert_to(left(coalesce(p_confirm_token, ''), 256), 'UTF8')), 'hex') then
    raise exception 'This draft link is not valid' using errcode = '42501';
  end if;
  v_m := public.dpdp__caller_membership(v_d.org_id);
  if v_m.id is null or v_m.id <> v_d.membership_id then
    raise exception 'This draft was made from someone else''s AI link -- only they can confirm it' using errcode = '42501';
  end if;
  if v_d.confirmed_at is not null then
    raise exception 'This draft has already been confirmed' using errcode = 'P0001';
  end if;
  if v_d.expires_at <= v_now then
    raise exception 'This draft has expired -- ask the AI for a fresh one' using errcode = 'P0001';
  end if;

  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;

  if v_d.obligation_id is not null then
    select o.* into v_o from dpdp.obligation o where o.id = v_d.obligation_id and o.org_id = v_d.org_id;
    if v_o.id is null then
      raise exception 'Job not found' using errcode = 'P0002';
    end if;
    select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  end if;
  v_name := coalesce(v_name, 'a job');

  case v_d.verb
    when 'ASSIGN', 'ADD_PERSON' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can give a job to someone' using errcode = '42501';
      end if;
      v_target_email := lower(trim(coalesce(v_d.payload ->> 'email', '')));
      if position('@' in v_target_email) = 0 then
        raise exception 'ASSIGN needs payload.email' using errcode = '22023';
      end if;
      select ie.identity_id into v_target_identity
      from dpdp.identity_email ie
      where lower(ie.email) = v_target_email
      order by ie.is_primary desc
      limit 1;
      if v_target_identity is null then
        v_target_identity := replace(gen_random_uuid()::text, '-', '');
        insert into dpdp.identity (id, primary_email, created_at) values (v_target_identity, v_target_email, v_now);
        insert into dpdp.identity_email (id, identity_id, email, is_primary)
        values (replace(gen_random_uuid()::text, '-', ''), v_target_identity, v_target_email, true);
      end if;
      if not exists (select 1 from dpdp.membership m where m.identity_id = v_target_identity and m.org_id = v_d.org_id) then
        insert into dpdp.membership (id, identity_id, org_id, level, joined_via, created_at)
        values (replace(gen_random_uuid()::text, '-', ''), v_target_identity, v_d.org_id, 'staff', 'named_in_role', v_now);
      end if;
      update dpdp.obligation set assigned_person_id = v_target_identity where id = v_o.id;
      v_what := 'gave "' || v_name || '" to a person';

    when 'SET_DUE' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can change when a job is due' using errcode = '42501';
      end if;
      update dpdp.obligation set due_on = (v_d.payload ->> 'dueOn')::date where id = v_o.id;
      v_what := 'set "' || v_name || '" due on ' || (v_d.payload ->> 'dueOn');

    when 'NOTE' then
      v_what := 'added a note to "' || v_name || '"';
      v_detail := left(v_d.payload ->> 'text', 1000);

    when 'MARK_NA' then
      if v_m.level <> 'owner' then
        raise exception 'Only the owner can mark a job as not applicable' using errcode = '42501';
      end if;
      update dpdp.obligation set state = 'not_applicable', na_reason = left(v_d.payload ->> 'reason', 1000) where id = v_o.id;
      v_what := 'marked "' || v_name || '" as not applicable';
      v_detail := left(v_d.payload ->> 'reason', 1000);

    when 'DRAFT' then
      v_what := 'drafted ' || coalesce(nullif(left(v_d.payload ->> 'docKind', 80), ''), 'a document')
        || case when v_d.obligation_id is not null then ' for "' || v_name || '"' else '' end;
      v_detail := left(v_d.payload ->> 'text', 1000);

    when 'MARK_DONE' then
      perform public.dpdp_mark_done(v_o.id);
      v_what := 'marked "' || v_name || '" done';

    when 'OWNER_CONFIRM' then
      perform public.dpdp_owner_confirm_setup(v_d.org_id);
      v_what := 'confirmed the list their CA set up';

    else
      raise exception 'A % draft cannot be confirmed here yet -- do it on your page. Nothing has changed.', v_d.verb using errcode = 'P0001';
  end case;

  update dpdp.ai_draft set confirmed_at = v_now, confirmed_by = v_m.identity_id where id = v_d.id;

  perform public.dpdp__append_event(
    v_d.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'ai_draft_confirmed',
    'drafted by AI, confirmed by ' || case when v_m.level = 'owner' then 'an owner' else 'a member' end || ' -- ' || v_what,
    v_detail,
    p_job_id => v_d.obligation_id
  );

  return jsonb_build_object('ok', true, 'verb', v_d.verb, 'obligationId', v_d.obligation_id);
end
$$;

-- public.dpdp_mark_done: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_mark_done(p_obligation_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_email text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_dep_state text;
  v_name text;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Not a member of this organisation' using errcode = '42501';
  end if;
  if v_o.assigned_person_id is distinct from v_identity and v_m.level <> 'owner' then
    raise exception 'Not your job' using errcode = '42501';
  end if;
  if v_o.depends_on_obligation_id is not null then
    select d.state into v_dep_state from dpdp.obligation d where d.id = v_o.depends_on_obligation_id;
    if v_dep_state is not null and v_dep_state <> 'closed' then
      raise exception 'Waiting — the step before this one isn''t done yet' using errcode = 'P0001';
    end if;
  end if;

  update dpdp.obligation
  set state = 'closed', progress_done = progress_total, closed_at = (clock_timestamp() at time zone 'UTC'), closed_by = v_identity
  where id = v_o.id;

  select i.primary_email into v_email from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_accepted', 'Said Yes to "' || coalesce(v_name, 'a job') || '"', p_job_id => v_o.id);
  return jsonb_build_object('ok', true);
end
$$;

-- public.dpdp_mark_not_applicable: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_mark_not_applicable(p_obligation_id text, p_reason text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_reason text := nullif(btrim(coalesce(p_reason, ''), E' \t\r\n'), '');
  v_name text;
begin
  v_identity := public.dpdp__caller_identity_id();
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id for update;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_o.assigned_person_id is distinct from v_identity and v_m.level <> 'owner' then
    raise exception 'Not your job' using errcode = '42501';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if length(v_reason) > 1000 then
    raise exception 'A reason can be 1000 characters at most' using errcode = '22023';
  end if;

  update dpdp.obligation
  set state = 'not_applicable', na_reason = coalesce(v_reason, 'Marked ‘doesn’t apply’')
  where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_not_my_job', 'Marked "' || coalesce(v_name, 'a job') || '" as not applicable', v_reason, p_job_id => v_o.id);
  return jsonb_build_object('ok', true);
end
$$;

-- public.dpdp_set_due_date: the 0771 body; the only change is that each History call now passes the job id (p_job_id).
create or replace function public.dpdp_set_due_date(p_obligation_id text, p_due_on date)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_identity text;
  v_label text;
  v_o dpdp.obligation;
  v_m dpdp.membership;
  v_name text;
  v_today date := (clock_timestamp() at time zone 'Asia/Kolkata')::date;
begin
  v_identity := public.dpdp__caller_identity_id();
  -- for update: the state checked below is the state written over; a Yes recorded a moment earlier waits, then is seen.
  select o.* into v_o from dpdp.obligation o where o.id = p_obligation_id for update;
  if v_identity is null or v_o.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  v_m := public.dpdp__caller_membership(v_o.org_id);
  if v_m.id is null then
    raise exception 'Job not found' using errcode = 'P0002';
  end if;
  if v_m.level <> 'owner' then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  if p_due_on is null then
    raise exception 'A date is required' using errcode = '22023';
  end if;
  if v_o.state in ('closed', 'submitted') then
    raise exception 'Already closed' using errcode = 'P0001';
  end if;
  if v_o.state = 'not_applicable' then
    raise exception 'Doesn''t apply' using errcode = 'P0001';
  end if;
  if p_due_on < v_today - 30 or p_due_on > v_today + 400 then
    raise exception 'Pick a date from % to %', to_char(v_today - 30, 'YYYY-MM-DD'), to_char(v_today + 400, 'YYYY-MM-DD') using errcode = '22023';
  end if;

  update dpdp.obligation set due_on = p_due_on where id = v_o.id;

  select i.primary_email into v_label from dpdp.identity i where i.id = v_identity;
  select t.name into v_name from dpdp.obligation_template t where t.id = v_o.template_id;
  perform public.dpdp__append_event(
    v_o.org_id, v_identity, case when v_m.level = 'owner' then 'An owner' else 'A member' end, 'obligation_due_changed',
    'Set "' || coalesce(v_name, 'a job') || '" due on ' || to_char(p_due_on, 'YYYY-MM-DD'),
    'It was due on ' || coalesce(to_char(v_o.due_on, 'YYYY-MM-DD'), 'no date'),
    p_job_id => v_o.id
  );
  return jsonb_build_object('ok', true, 'dueOn', to_char(p_due_on, 'YYYY-MM-DD'));
end
$$;

-- 5. The 'who did it' label for an entry. Never an e-mail address. Internal: only the AI link functions below call it.
create or replace function public.dpdp__ai_event_done_by(p_label text, p_identity_id text, p_org_id text)
returns text
language sql stable
set search_path = ''
as $$
  select case
    when p_label is null then 'A member'
    when position('@' in p_label) = 0 then p_label
    when exists (select 1 from dpdp.membership m where m.identity_id = p_identity_id and m.org_id = p_org_id and m.level = 'owner') then 'An owner'
    else 'A member'
  end
$$;
revoke all on function public.dpdp__ai_event_done_by(text, text, text) from public, anon, authenticated;

-- 4. The AI link's job detail and history.
create or replace function public.dpdp_ai_link_job(p_token text, p_job_id text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_row dpdp.ai_job_row;
  v_t dpdp.obligation_template;
  v_o dpdp.obligation;
  v_sent integer;
  v_actions jsonb;
  v_history jsonb;
  v_kind text;
begin
  v_l := public.dpdp__ai_link_for_token(p_token);
  select r.* into v_row from public.dpdp__ai_link_job_rows(v_l) r where r.id = p_job_id;
  if v_row.id is null then
    raise exception 'That job does not exist, or is not one this link can see' using errcode = 'P0002';
  end if;
  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  select o.* into v_o from dpdp.obligation o where o.id = v_row.id;
  select t.* into v_t from dpdp.obligation_template t where t.id = v_o.template_id;
  select count(*) into v_sent from dpdp.email_action_token e where e.obligation_id = v_o.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'verb', a.verb, 'value', a.value,
    'appliedAt', to_char(a.applied_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoableUntil', to_char(a.undoable_until, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'undoneAt', case when a.undone_at is null then null else to_char(a.undone_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end
  ) order by a.applied_at desc), '[]'::jsonb)
  into v_actions
  from dpdp.ai_action a
  where a.obligation_id = v_o.id and a.org_id = v_m.org_id;

  -- 0807: a staff or parent link sees EVERY entry written about this job (whoever wrote it), found by the job id stored on the entry.
  -- It never matches on the job's name in the text. Entries with no job id (old ones) are not shown to a staff or parent link.
  -- Organiser, host, admin and SPOC links keep the earlier name match and also see the entries that carry this job's id.
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind,
    'summary', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.summary, v_email) else e.summary end,
    'detail', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.detail, v_email) else e.detail end,
    'actorLabel', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.actor_label, v_email) else e.actor_label end,
    'doneBy', public.dpdp__ai_event_done_by(e.actor_label, e.actor_identity_id, e.org_id),
    'jobId', e.job_id,
    'jobState', case when v_row.yes then 'closed' when v_row.na then 'not applicable' else 'open' end,
    'occurredAt', to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) order by e.occurred_at desc), '[]'::jsonb)
  into v_history
  from (
    select ev.* from dpdp.event ev
    where ev.org_id = v_m.org_id
      and (ev.job_id = v_o.id
           or (v_kind not in ('staff', 'parent') and position('"' || v_t.name || '"' in ev.summary) > 0))
    order by ev.occurred_at desc
    limit 100
  ) e;

  return public.dpdp__ai_job_json(v_row) || jsonb_build_object(
    'plainText', v_t.plain_text,
    'sectionRef', v_t.section_ref,
    'proofKind', v_t.proof_kind::text,
    'roleTag', v_t.role_tag,
    'templateKey', v_t.key,
    'naReason', v_o.na_reason,
    'closedAt', case when v_o.closed_at is null then null else to_char(v_o.closed_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
    'emailsSent', v_sent,
    'aiActions', v_actions,
    'history', v_history
  );
end
$$;

create or replace function public.dpdp_ai_link_history(p_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_l dpdp.ai_link;
  v_m dpdp.membership;
  v_email text;
  v_kind text;
  v_job_ids text[];
  v_out jsonb;
begin
  v_l := public.dpdp__ai_link_for_token(p_token);
  select m.* into v_m from dpdp.membership m where m.id = v_l.membership_id;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_m.identity_id;
  v_kind := public.dpdp__viewer_kind(v_m.id);
  if v_kind in ('staff', 'parent') then
    -- the jobs this person holds (given to them, or a group they are in): the same rows the link's jobs list shows
    select coalesce(array_agg(r.id), '{}'::text[]) into v_job_ids from public.dpdp__ai_link_job_rows(v_l) r;
  end if;

  -- 0807: a staff or parent link sees every entry on a job it holds, whoever wrote it, found by the job id stored on the entry.
  -- Entries with no job id (old ones) and entries on other people's jobs are not shown to it. It never matches on a name in the text.
  -- Organiser, host, admin and SPOC links see the whole history, as before (including old entries with no job id).
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind,
    'summary', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.summary, v_email) else e.summary end,
    'detail', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.detail, v_email) else e.detail end,
    'actorLabel', case when v_l.hide_emails then public.dpdp__ai_mask_emails(e.actor_label, v_email) else e.actor_label end,
    'doneBy', public.dpdp__ai_event_done_by(e.actor_label, e.actor_identity_id, e.org_id),
    'jobId', e.job_id,
    'jobName', e.job_name,
    'jobState', case
      when e.job_state is null then null
      when e.job_state in ('closed', 'submitted') then 'closed'
      when e.job_state = 'not_applicable' then 'not applicable'
      else 'open' end,
    'occurredAt', to_char(e.occurred_at, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  ) order by e.occurred_at desc), '[]'::jsonb)
  into v_out
  from (
    select ev.*, o.state as job_state, t.name as job_name
    from dpdp.event ev
    left join dpdp.obligation o on o.id = ev.job_id and o.org_id = ev.org_id
    left join dpdp.obligation_template t on t.id = o.template_id
    where ev.org_id = v_m.org_id
      and (v_kind not in ('staff', 'parent')
           or ev.job_id = any(v_job_ids))
    order by ev.occurred_at desc
    limit 500
  ) e;
  return v_out;
end
$$;

revoke all on function public.dpdp_ai_link_job(text, text) from public, anon, authenticated;
revoke all on function public.dpdp_ai_link_history(text) from public, anon, authenticated;
grant execute on function public.dpdp_ai_link_job(text, text) to service_role, app_runtime;
grant execute on function public.dpdp_ai_link_history(text) to service_role, app_runtime;

commit;
