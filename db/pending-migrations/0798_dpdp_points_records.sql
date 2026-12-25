-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-003   Date: 2026-12-25
-- Migration 0798. Apply AFTER 0797. Status: NOT APPLIED to any live database.
--
-- Purpose (docs/dpdp-points-19-37.md, points 21, 23, 24, 27, 30 to 37):
--   dates and places on records the organisation already keeps, a firm's view of its clients, a stored
--   internal review, and an owner-run client exit. It adds. The daily clock list gets a second version beside
--   the old one, which is not changed; the old evidence pack body is kept and called, not copied.
--
-- Order: deploy the dpdp-monday-email function first (it works without this migration), then apply this, then the app.
--
-- Rollback: db/pending-migrations/down/0798_dpdp_points_records.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
-- Give up rather than queue behind running work.
set local lock_timeout = '5s';
do $$
begin
  if to_regprocedure('dpdp.end_firm_client(text)') is not null then
    raise exception 'Migration 0800 or later is applied: do not run 0798 again';
  end if;
end
$$;

-- New columns. All are optional so that every existing row stays valid.
alter table dpdp.icp_item add column if not exists location_zone text check (location_zone is null or location_zone in ('in_india', 'outside_india', 'not_sure'));
alter table dpdp.icp_item add column if not exists retention_start date;
alter table dpdp.icp_item add column if not exists child_exemption_reason text
  check (child_exemption_reason is null or (char_length(child_exemption_reason) between 3 and 200 and child_exemption_reason !~ '@' and child_exemption_reason !~ '[0-9][0-9 -]{8,}[0-9]'));
alter table dpdp.grievance add column if not exists first_reply_at timestamp;
alter table dpdp.rights_request add column if not exists first_reply_at timestamp;
-- Rows that exist already stay empty: nobody recorded first replies then, so none of them is called late.
-- Rows added from now on are tracked.
alter table dpdp.grievance add column if not exists reply_tracked boolean;
alter table dpdp.grievance alter column reply_tracked set default true;
alter table dpdp.rights_request add column if not exists reply_tracked boolean;
alter table dpdp.rights_request alter column reply_tracked set default true;
alter table dpdp.icp_erasure add column if not exists told_on date;
alter table dpdp.icp_erasure add column if not exists retention_for date;
alter table dpdp.breach add column if not exists individuals_told_count integer check (individuals_told_count is null or individuals_told_count >= 0);
alter table dpdp.breach add column if not exists individuals_told_on date;
-- A record of evidence is never edited (0762), so its renewal date and safeguard job are kept beside it.
create table if not exists dpdp.icp_renewal (
  evidence_id text primary key references dpdp.icp_evidence (id) on delete cascade,
  org_id text not null references dpdp.organisation (id),
  obligation_id text,
  renew_on date
);
alter table dpdp.icp_renewal enable row level security;
revoke all on table dpdp.icp_renewal from public, anon, authenticated;

-- Who started an ending: the platform operator (every row that exists already) or the organisation's owner.
alter table dpdp.org_offboarding add column if not exists started_by text not null default 'operator' check (started_by in ('operator', 'owner'));

create or replace function dpdp.on_legal_hold(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.audit_org_policy p where p.org_id = p_org_id and p.legal_hold)
$$;
revoke all on function dpdp.on_legal_hold(text) from public, anon, authenticated;

-- One automatic deletion task per register line and start date (point 30).
create unique index if not exists icp_erasure_retention_once on dpdp.icp_erasure (item_id, retention_for) where retention_for is not null;

-- ---------------------------------------------------------------------
-- Point 31: a deletion for a line that lists recipients cannot be closed as done until they have been told.
-- ---------------------------------------------------------------------
create or replace function dpdp.erasure_needs_told()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.state = 'done' and old.state = 'open' and new.told_on is null and new.item_id is not null
     and exists (select 1 from dpdp.icp_item i where i.id = new.item_id and nullif(btrim(coalesce(i.recipients, '')), '') is not null) then
    raise exception 'Record the date the recipients were told or confirmed, then mark it done' using errcode = '22023';
  end if;
  return new;
end
$$;
revoke all on function dpdp.erasure_needs_told() from public, anon, authenticated;
drop trigger if exists icp_erasure_needs_told on dpdp.icp_erasure;
create trigger icp_erasure_needs_told before update on dpdp.icp_erasure for each row execute function dpdp.erasure_needs_told();

create or replace function public.dpdp_icp_erasure_told(p_org_id text, p_erasure_id text, p_on date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_n integer;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if p_on is null or p_on > (clock_timestamp() at time zone 'UTC')::date + 1 or p_on < date '2020-01-01' then raise exception 'Check the date' using errcode = '22023'; end if;
  update dpdp.icp_erasure set told_on = p_on where id = p_erasure_id and org_id = p_org_id and state = 'open';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'That erasure was not found or is already closed' using errcode = 'P0002'; end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'icp_erasure_told', 'Recorded that the recipients were told about 1 deletion', p_erasure_id);
  return jsonb_build_object('ok', true);
end
$$;

-- Point 30: the daily step. It only creates the task; it deletes no data.
create or replace function dpdp.icp_retention_tasks(p_today date default null)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_today date := coalesce(p_today, (clock_timestamp() at time zone 'UTC')::date);
  v_n integer;
begin
  insert into dpdp.icp_erasure (org_id, item_id, scope, trigger_kind, due_on, retention_for)
  select i.org_id, i.id, left(i.name, 160), 'retention_ended', v_today + 30, i.retention_start
    from dpdp.icp_item i
   where i.status = 'active' and i.retention_start is not null and i.retention_days is not null
     and i.retention_start + i.retention_days < v_today
  on conflict (item_id, retention_for) where retention_for is not null do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end
$$;
revoke all on function dpdp.icp_retention_tasks(date) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('dpdp-retention-tasks', '20 2 * * *', 'select dpdp.icp_retention_tasks()');
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- Points 27, 30, 32: the extra facts on one register line. Only the keys that are sent are changed.
-- ---------------------------------------------------------------------
create or replace function public.dpdp_icp_item_extra(p_org_id text, p_item_id text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_zone text := nullif(btrim(coalesce(p ->> 'locationZone', '')), '');
  v_start date;
  v_reason text := nullif(btrim(coalesce(p ->> 'childExemptionReason', '')), '');
  v_n integer;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if v_zone is not null and v_zone not in ('in_india', 'outside_india', 'not_sure') then raise exception 'Pick inside India, outside India or not sure' using errcode = '22023'; end if;
  begin
    v_start := nullif(p ->> 'retentionStart', '')::date;
  exception when others then
    raise exception 'Check the date' using errcode = '22023';
  end;
  if v_start is not null and (v_start < date '1950-01-01' or v_start > (clock_timestamp() at time zone 'UTC')::date + 3650) then raise exception 'Check the date' using errcode = '22023'; end if;
  if v_reason is not null and (char_length(v_reason) < 3 or char_length(v_reason) > 200 or not dpdp.icp_not_contact(v_reason)) then
    raise exception 'Give the reason in 3 to 200 characters, without any e-mail address or phone number' using errcode = '22023';
  end if;
  update dpdp.icp_item set
    location_zone = case when p ? 'locationZone' then v_zone else location_zone end,
    retention_start = case when p ? 'retentionStart' then v_start else retention_start end,
    child_exemption_reason = case when p ? 'childExemptionReason' then v_reason else child_exemption_reason end,
    updated_at = (clock_timestamp() at time zone 'UTC')
  where id = p_item_id and org_id = p_org_id and status = 'active';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'That register line was not found' using errcode = 'P0002'; end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'icp_item_updated', 'Updated 1 register line', p_item_id);
  return jsonb_build_object('ok', true);
end
$$;

-- Point 21: the first reply to a request or grievance. Set once; it is a record of when it happened.
create or replace function public.dpdp_icp_first_reply(p_org_id text, p_ref text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_n integer;
begin
  perform set_config('dpdp.allow_locked', 'on', true);
  v_m := public.dpdp__icp_member(p_org_id, true);
  update dpdp.grievance set first_reply_at = v_now where org_id = p_org_id and ref = p_ref and first_reply_at is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    update dpdp.rights_request set first_reply_at = v_now where org_id = p_org_id and ref = p_ref and first_reply_at is null;
    get diagnostics v_n = row_count;
  end if;
  if v_n = 0 then raise exception 'That request was not found or already has a first reply on record' using errcode = 'P0002'; end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'icp_first_reply', 'Recorded a first reply', p_ref);
  return jsonb_build_object('ok', true);
end
$$;

-- Point 24: the four things a notice to affected people must say, and when it was sent to how many.
create or replace function public.dpdp_icp_breach_notice(p_org_id text, p_breach_id text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  b dpdp.breach;
  v_text text;
  v_key text;
  v_count integer;
  v_on date;
begin
  perform set_config('dpdp.allow_locked', 'on', true);
  v_m := public.dpdp__icp_member(p_org_id, true);
  select * into b from dpdp.breach where id = p_breach_id and org_id = p_org_id for update;
  if b.id is null then raise exception 'That record was not found' using errcode = 'P0002'; end if;
  if b.state = 'closed' then raise exception 'This breach record is closed' using errcode = '55000'; end if;
  foreach v_key in array array['consequences', 'steps', 'personCanDo', 'contact'] loop
    v_text := btrim(coalesce(p ->> v_key, ''));
    if char_length(v_text) > 1000 then raise exception 'Each part can be 1000 characters at most' using errcode = '22023'; end if;
  end loop;
  -- The contact line is the one place where the organisation's own e-mail address or phone number belongs.
  if not (dpdp.icp_not_contact(nullif(btrim(coalesce(p ->> 'consequences', '')), '')) and dpdp.icp_not_contact(nullif(btrim(coalesce(p ->> 'steps', '')), ''))
          and dpdp.icp_not_contact(nullif(btrim(coalesce(p ->> 'personCanDo', '')), ''))) then
    raise exception 'Leave out any person''s e-mail address or phone number' using errcode = '22023';
  end if;
  update dpdp.breach set
    individual_consequences = coalesce(nullif(btrim(p ->> 'consequences'), ''), individual_consequences),
    individual_mitigation = coalesce(nullif(btrim(p ->> 'steps'), ''), individual_mitigation),
    individual_safety_measures = coalesce(nullif(btrim(p ->> 'personCanDo'), ''), individual_safety_measures),
    individual_contact = coalesce(nullif(btrim(p ->> 'contact'), ''), individual_contact)
  where id = b.id returning * into b;
  if nullif(p ->> 'sentOn', '') is not null or nullif(p ->> 'sentCount', '') is not null then
    begin
      v_on := (p ->> 'sentOn')::date;
      v_count := (p ->> 'sentCount')::integer;
    exception when others then
      raise exception 'Give the date sent and the number of people' using errcode = '22023';
    end;
    if v_on is null or v_count is null or v_count < 0 or v_on > (clock_timestamp() at time zone 'UTC')::date + 1 then raise exception 'Give the date sent and the number of people' using errcode = '22023'; end if;
    if b.individual_consequences is null or b.individual_mitigation is null or b.individual_safety_measures is null or b.individual_contact is null then
      raise exception 'Fill all four parts of the notice before recording that it was sent' using errcode = '22023';
    end if;
    update dpdp.breach set individuals_told_count = v_count, individuals_told_on = v_on,
      individuals_notified_at = coalesce(individuals_notified_at, v_on::timestamp)
    where id = b.id;
  end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'breach_updated', 'Updated the notice to affected people', b.id);
  return jsonb_build_object('ok', true);
end
$$;

-- Point 33: tie a proof to a safeguard job and give it a renewal date.
create or replace function public.dpdp_icp_evidence_renewal(p_org_id text, p_evidence_id text, p_obligation_id text, p_renew_on date)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if p_obligation_id is not null and not exists (select 1 from dpdp.obligation o where o.id = p_obligation_id and o.org_id = p_org_id) then
    raise exception 'That job was not found' using errcode = 'P0002';
  end if;
  if p_renew_on is not null and (p_renew_on < date '2000-01-01' or p_renew_on > (clock_timestamp() at time zone 'UTC')::date + 3650) then
    raise exception 'Check the date' using errcode = '22023';
  end if;
  if not exists (select 1 from dpdp.icp_evidence x where x.id = p_evidence_id and x.org_id = p_org_id and x.withdrawn_at is null) then
    raise exception 'That record was not found' using errcode = 'P0002';
  end if;
  insert into dpdp.icp_renewal (evidence_id, org_id, obligation_id, renew_on) values (p_evidence_id, p_org_id, p_obligation_id, p_renew_on)
  on conflict (evidence_id) do update set obligation_id = excluded.obligation_id, renew_on = excluded.renew_on;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'icp_evidence_renewal', 'Set the renewal date of 1 record', p_evidence_id);
  return jsonb_build_object('ok', true);
end
$$;

-- One read for the screen: the new facts beside the lists that dpdp_icp_prove_overview already returns.
create or replace function public.dpdp_icp_followups(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (clock_timestamp() at time zone 'UTC')::date;
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return jsonb_build_object(
    'isOwner', v_m.level = 'owner',
    'requests', (select coalesce(jsonb_agg(q.j order by q.ref), '[]'::jsonb) from (
        select g.ref, jsonb_build_object('ref', g.ref, 'firstReplyOn', to_char(g.first_reply_at, 'YYYY-MM-DD'),
                 'firstReplyLate', coalesce(g.reply_tracked, false) and g.state = 'open' and g.first_reply_at is null and g.received_at is not null and g.received_at::date + 14 < v_today) as j
          from dpdp.grievance g where g.org_id = p_org_id
        union all
        select r.ref, jsonb_build_object('ref', r.ref, 'firstReplyOn', to_char(r.first_reply_at, 'YYYY-MM-DD'),
                 'firstReplyLate', coalesce(r.reply_tracked, false) and r.answered_at is null and r.first_reply_at is null and r.received_at::date + 14 < v_today)
          from dpdp.rights_request r where r.org_id = p_org_id) q),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'locationZone', i.location_zone,
        'retentionStart', to_char(i.retention_start, 'YYYY-MM-DD'), 'retentionDays', i.retention_days,
        'children', coalesce(i.children, false), 'lawfulBasis', i.lawful_basis, 'childExemptionReason', i.child_exemption_reason
      ) order by i.name), '[]'::jsonb) from dpdp.icp_item i where i.org_id = p_org_id and i.status = 'active'),
    'erasures', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'toldOn', to_char(e.told_on, 'YYYY-MM-DD'),
        'needsTold', nullif(btrim(coalesce(i.recipients, '')), '') is not null, 'recipients', i.recipients) order by e.due_on), '[]'::jsonb)
      from dpdp.icp_erasure e left join dpdp.icp_item i on i.id = e.item_id where e.org_id = p_org_id),
    'breaches', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'consequences', b.individual_consequences, 'steps', b.individual_mitigation,
        'personCanDo', b.individual_safety_measures, 'contact', b.individual_contact, 'sentOn', to_char(b.individuals_told_on, 'YYYY-MM-DD'), 'sentCount', b.individuals_told_count
      ) order by b.became_aware_at desc), '[]'::jsonb) from dpdp.breach b where b.org_id = p_org_id),
    'renewals', (select coalesce(jsonb_agg(jsonb_build_object('evidenceId', x.id, 'obligationId', coalesce(n.obligation_id, x.obligation_id), 'job', t.name,
        'renewOn', to_char(n.renew_on, 'YYYY-MM-DD'), 'due', n.renew_on is not null and n.renew_on <= v_today)), '[]'::jsonb)
      from dpdp.icp_evidence x left join dpdp.icp_renewal n on n.evidence_id = x.id
      left join dpdp.obligation o on o.id = coalesce(n.obligation_id, x.obligation_id) left join dpdp.obligation_template t on t.id = o.template_id
      where x.org_id = p_org_id and x.withdrawn_at is null and (n.evidence_id is not null or x.obligation_id is not null)),
    'jobs', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', t.name) order by t.name, o.id), '[]'::jsonb)
      from dpdp.obligation o join dpdp.obligation_template t on t.id = o.template_id where o.org_id = p_org_id and o.state <> 'not_applicable')
  );
end
$$;

-- ---------------------------------------------------------------------
-- Points 32 and 34: the evidence pack. The earlier function is moved aside once and called from the new one.
-- ---------------------------------------------------------------------
do $$
begin
  if to_regprocedure('dpdp.icp_evidence_pack_base(text)') is null then
    alter function public.dpdp_icp_evidence_pack(text) set schema dpdp;
    alter function dpdp.dpdp_icp_evidence_pack(text) rename to icp_evidence_pack_base;
    revoke all on function dpdp.icp_evidence_pack_base(text) from public, anon, authenticated, app_runtime, service_role;
  end if;
end
$$;

create or replace function public.dpdp_icp_evidence_pack(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb := dpdp.icp_evidence_pack_base(p_org_id);   -- it checks that the caller may read this organisation
  v_weekly integer;
begin
  select count(*) into v_weekly from dpdp.icp_run r where r.org_id = p_org_id;
  v := jsonb_set(v, '{totals,weeklyRecord}', to_jsonb(v_weekly), true);
  if jsonb_array_length(v -> 'weeklyRecord') < v_weekly then v := jsonb_set(v, '{truncated}', 'true'::jsonb, true); end if;
  return v || jsonb_build_object(
    'outsideIndia', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'kind', i.kind, 'locationZone', i.location_zone) order by i.location_zone, i.name), '[]'::jsonb)
      from dpdp.icp_item i where i.org_id = p_org_id and i.status = 'active' and i.location_zone in ('outside_india', 'not_sure')));
end
$$;

-- ---------------------------------------------------------------------
-- Points 21 and 23: a second daily clock list, with grievances, the 14-day first reply and the detailed report.
-- dpdp.legal_clocks stays as it is, so a mail function that does not know the new entries keeps getting what it knows.
-- ---------------------------------------------------------------------
create or replace function dpdp.legal_clocks_v2(p_now timestamptz default now(), p_org_id text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_day text := to_char(p_now at time zone 'Asia/Kolkata', 'YYYY-MM-DD');
  v_utc timestamp := (p_now at time zone 'UTC');
  v_leaks jsonb;
  v_rights jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(x) order by x."deadlineAt"), '[]'::jsonb) into v_leaks
  from (
    select b.id as "breachId", b.org_id as "orgId", o.name as "orgName",
      to_char(b.became_aware_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "becameAwareAt",
      to_char(b.deadline_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "deadlineAt",
      round((extract(epoch from (b.deadline_at - v_utc)) / 3600.0)::numeric, 1) as "hoursLeft",
      (b.board_notified_at is not null) as "boardNotified",
      (b.board_detailed_at is not null) as "boardDetailed",
      (b.individuals_notified_at is not null) as "individualsNotified",
      b.scope_person_count as "scopePersonCount",
      ('leak:' || b.id || ':' || v_day) as "periodKey",
      dpdp.org_notice_recipients(b.org_id) as recipients
    from dpdp.breach b join dpdp.organisation o on o.id = b.org_id
    where b.state <> 'closed'
      and (b.board_notified_at is null or b.board_detailed_at is null or b.individuals_notified_at is null)
      and (p_org_id is null or b.org_id = p_org_id)
  ) x;

  select coalesce(jsonb_agg(to_jsonb(x) order by x."dueAt"), '[]'::jsonb) into v_rights
  from (
    select q.id as "requestId", q.ref, q.kind, q.org_id as "orgId", o.name as "orgName",
      to_char(q.received_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "receivedAt",
      to_char(q.due_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "dueAt",
      floor(extract(epoch from (q.due_at - v_utc)) / 86400.0)::int as "daysLeft",
      (coalesce(q.reply_tracked, false) and q.first_reply_at is null and q.received_at + interval '14 days' < v_utc) as "noFirstReply",
      ('rights:' || q.id || ':' || v_day) as "periodKey",
      dpdp.org_notice_recipients(q.org_id) as recipients
    from (
      select r.id, r.ref, r.kind, r.org_id, r.received_at, r.due_at, r.first_reply_at, r.reply_tracked
        from dpdp.rights_request r where r.answered_at is null and r.state <> 'closed'
      union all
      select g.id, g.ref, 'grievance', g.org_id, coalesce(g.received_at, g.officer_due_at - interval '30 days'), g.officer_due_at, g.first_reply_at, g.reply_tracked
        from dpdp.grievance g where g.state = 'open'
    ) q join dpdp.organisation o on o.id = q.org_id
    where (q.due_at <= v_utc + interval '10 days' or (coalesce(q.reply_tracked, false) and q.first_reply_at is null and q.received_at + interval '14 days' < v_utc))
      and (p_org_id is null or q.org_id = p_org_id)
  ) x;

  return jsonb_build_object('day', v_day, 'leaks', v_leaks, 'rights', v_rights);
end
$$;
revoke all on function dpdp.legal_clocks_v2(timestamptz, text) from public, anon, authenticated;

create or replace function public.dpdp_timer_legal_clocks_v2(p_now timestamptz default now(), p_org_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select dpdp.legal_clocks_v2(p_now, p_org_id)
$$;
revoke all on function public.dpdp_timer_legal_clocks_v2(timestamptz, text) from public, anon, authenticated;
grant execute on function public.dpdp_timer_legal_clocks_v2(timestamptz, text) to service_role;

-- ---------------------------------------------------------------------
-- Point 35: the firm's view of what needs attention, for the caller's own clients only (the list comes from dpdp_my_clients).
-- ---------------------------------------------------------------------
create or replace function public.dpdp_my_client_risks()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (clock_timestamp() at time zone 'UTC')::date;
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'orgId', c.org_id,
      'openRequests', (select count(*) from dpdp.rights_request r where r.org_id = c.org_id and r.answered_at is null)
                    + (select count(*) from dpdp.grievance g where g.org_id = c.org_id and g.state = 'open'),
      'overdueRequests', (select count(*) from dpdp.rights_request r where r.org_id = c.org_id and r.answered_at is null and r.due_at::date < v_today)
                       + (select count(*) from dpdp.grievance g where g.org_id = c.org_id and g.state = 'open' and g.officer_due_at::date < v_today),
      'openBreaches', (select count(*) from dpdp.breach b where b.org_id = c.org_id and b.state <> 'closed'),
      'overdueDeletions', (select count(*) from dpdp.icp_erasure e where e.org_id = c.org_id and e.state = 'open' and e.due_on < v_today),
      'unsignedHelpers', (select count(*) from dpdp.icp_item i where i.org_id = c.org_id and i.status = 'active' and i.kind = 'vendor' and i.agreement_status is distinct from 'signed')
    )), '[]'::jsonb)
    from (select e -> 'org' ->> 'id' as org_id from jsonb_array_elements(public.dpdp_my_clients()) e) c
  );
end
$$;

-- ---------------------------------------------------------------------
-- Point 36: an internal review by a named firm reviewer. The pack is stored with its fingerprint and cannot be edited.
-- ---------------------------------------------------------------------
create table if not exists dpdp.icp_review (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  org_id text not null references dpdp.organisation (id),
  period_from date not null,
  period_to date not null check (period_to >= period_from),
  reviewer_identity_id text not null,
  reviewer_name text not null check (char_length(btrim(reviewer_name)) between 2 and 120 and reviewer_name !~ '@'),
  remarks text check (remarks is null or (char_length(remarks) <= 500 and remarks !~ '@' and remarks !~ '[0-9][0-9 -]{8,}[0-9]')),
  pack jsonb not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
alter table dpdp.icp_review enable row level security;
revoke all on table dpdp.icp_review from public, anon, authenticated, app_runtime, service_role;

create or replace function dpdp.icp_review_no_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- The only allowed removal is the offboarding sweep removing a whole organisation that has ended.
  if tg_op = 'DELETE' and exists (select 1 from dpdp.org_offboarding f where f.org_id = old.org_id and f.state = 'exporting' and f.export_until < (clock_timestamp() at time zone 'UTC')) then return old; end if;
  raise exception 'A signed review cannot be changed' using errcode = '55000';
end
$$;
drop trigger if exists icp_review_no_change on dpdp.icp_review;
create trigger icp_review_no_change before update or delete on dpdp.icp_review for each row execute function dpdp.icp_review_no_change();

-- Firm staff are the person who set the organisation up, or a person given a firm job in it. The client owner is not one.
create or replace function dpdp.is_firm_member(p_m dpdp.membership)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_m.level <> 'owner' and (
    exists (select 1 from dpdp.organisation o where o.id = p_m.org_id and o.set_up_by_membership_id = p_m.id)
    or exists (select 1 from dpdp.obligation ob join dpdp.obligation_template t on t.id = ob.template_id
               where ob.org_id = p_m.org_id and ob.assigned_person_id = p_m.identity_id and ob.state <> 'not_applicable' and t.role_tag in ('CAPARTNER', 'CAMGR')))
$$;
revoke all on function dpdp.is_firm_member(dpdp.membership) from public, anon, authenticated;

create or replace function public.dpdp_icp_review_sign(p_org_id text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_from date;
  v_to date;
  v_name text := btrim(coalesce(p ->> 'reviewerName', ''));
  v_remarks text := nullif(btrim(coalesce(p ->> 'remarks', '')), '');
  v_pack jsonb;
  v_hash text;
  v_id text := replace(gen_random_uuid()::text, '-', '');
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if not dpdp.is_firm_member(v_m) then raise exception 'Only a reviewer from the firm can sign off a review' using errcode = '42501'; end if;
  begin
    v_from := (p ->> 'periodFrom')::date;
    v_to := (p ->> 'periodTo')::date;
  exception when others then
    raise exception 'Choose the period' using errcode = '22023';
  end;
  if v_from is null or v_to is null or v_to < v_from or v_to > (clock_timestamp() at time zone 'UTC')::date + 1 then raise exception 'Choose the period' using errcode = '22023'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 120 or v_name ~ '@' then raise exception 'Type the reviewer''s name' using errcode = '22023'; end if;
  if v_remarks is not null and (char_length(v_remarks) > 500 or not dpdp.icp_not_contact(v_remarks)) then raise exception 'Keep the remarks to 500 characters, without any e-mail address or phone number' using errcode = '22023'; end if;
  v_pack := public.dpdp_icp_evidence_pack(p_org_id);
  v_hash := encode(sha256(convert_to(v_pack::text, 'UTF8')), 'hex');
  insert into dpdp.icp_review (id, org_id, period_from, period_to, reviewer_identity_id, reviewer_name, remarks, pack, sha256)
  values (v_id, p_org_id, v_from, v_to, v_m.identity_id, v_name, v_remarks, v_pack, v_hash);
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'CA firm', 'icp_review_signed', 'Signed off an internal review (not a certification)', v_hash);
  return jsonb_build_object('ok', true, 'id', v_id, 'sha256', v_hash);
end
$$;

create or replace function public.dpdp_icp_reviews(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return jsonb_build_object('canSign', dpdp.is_firm_member(v_m), 'reviews',
    (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'periodFrom', to_char(r.period_from, 'YYYY-MM-DD'), 'periodTo', to_char(r.period_to, 'YYYY-MM-DD'),
        'reviewerName', r.reviewer_name, 'remarks', r.remarks, 'sha256', r.sha256, 'signedOn', to_char(r.signed_at, 'YYYY-MM-DD')) order by r.signed_at desc), '[]'::jsonb)
       from dpdp.icp_review r where r.org_id = p_org_id));
end
$$;

-- ---------------------------------------------------------------------
-- Point 37: the client owner ends the engagement. The firm's access stops at once; the owner can download everything for the
-- export period; the existing retention sweep deletes only after that period; History is kept.
-- ---------------------------------------------------------------------
create or replace function dpdp.require_owner(p_org_id text)
returns dpdp.membership language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if p_org_id is null or v_m.id is null or v_m.level <> 'owner' then raise exception 'Only the owner of this organisation can do this' using errcode = '42501'; end if;
  return v_m;
end
$$;
revoke all on function dpdp.require_owner(text) from public, anon, authenticated;

-- The organisation's firm side. Own: it is itself a professional's organisation. Has: somebody else looks after its file.
create or replace function dpdp.is_firm_own_org(p_org_id text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.account a where a.org_id = p_org_id and a.account_type = 'firm')
      or exists (select 1 from dpdp.account_client c where c.firm_org_id = p_org_id)
      or exists (select 1 from dpdp.membership me join dpdp.membership other on other.identity_id = me.identity_id and other.org_id <> p_org_id
                   join dpdp.organisation o on o.id = other.org_id and o.set_up_by_membership_id = other.id and other.level <> 'owner'
                  where me.org_id = p_org_id and me.level = 'owner' and me.state = 'active')
$$;
revoke all on function dpdp.is_firm_own_org(text) from public, anon, authenticated;

-- The people who stop having access: whoever set the file up, named CA partners and managers who work for a firm,
-- and every member of that firm's own account. Never an active owner who is not one of these.
create or replace function dpdp.firm_identities(p_org_id text)
returns setof text language sql stable security definer set search_path = '' as $$
  with seed as (
    select m.identity_id from dpdp.organisation o join dpdp.membership m on m.id = o.set_up_by_membership_id
     where o.id = p_org_id and m.level <> 'owner'
    union
    select m.identity_id from dpdp.membership m
     where m.org_id = p_org_id and m.level <> 'owner' and dpdp.is_firm_member(m)
       and exists (select 1 from dpdp.membership x join dpdp.organisation o on o.id = x.org_id
                    where x.identity_id = m.identity_id and x.org_id <> p_org_id
                      and (o.set_up_by_membership_id = x.id or exists (select 1 from dpdp.account a where a.org_id = o.id and a.account_type = 'firm')))
  ), firms as (
    select c.firm_org_id as org_id from dpdp.account_client c where c.client_org_id = p_org_id
    union
    select f.org_id from dpdp.membership f join seed s on s.identity_id = f.identity_id
     where f.org_id <> p_org_id and f.state = 'active'
       and exists (select 1 from dpdp.account a where a.org_id = f.org_id and a.account_type = 'firm')
  )
  select identity_id from seed
  union
  select m.identity_id from dpdp.membership m join firms f on f.org_id = m.org_id where m.state <> 'revoked'
$$;
revoke all on function dpdp.firm_identities(text) from public, anon, authenticated;

create or replace function public.dpdp_client_exit(p_org_id text, p_confirm_name text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_days integer;
  v_until timestamp;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_n integer;
begin
  perform set_config('dpdp.allow_locked', 'on', true);
  v_m := dpdp.require_owner(p_org_id);
  if dpdp.on_legal_hold(p_org_id) then raise exception 'The engagement cannot be ended here while a legal hold is in place' using errcode = '55000'; end if;
  if dpdp.is_firm_own_org(p_org_id) then raise exception 'This is the firm''s own organisation, so there is no engagement to end here' using errcode = '55000'; end if;
  if not exists (select 1 from dpdp.membership x where x.org_id = p_org_id and x.state <> 'revoked' and x.identity_id <> v_m.identity_id
                   and x.identity_id in (select dpdp.firm_identities(p_org_id))) then
    raise exception 'No firm has access to this organisation' using errcode = '55000';
  end if;
  if lower(btrim(coalesce(p_confirm_name, ''))) <> (select lower(btrim(o.name)) from dpdp.organisation o where o.id = p_org_id) then
    raise exception 'Type the organisation''s name exactly to confirm' using errcode = '22023';
  end if;
  update dpdp.membership x set state = 'revoked'
   where x.org_id = p_org_id and x.state <> 'revoked' and x.identity_id <> v_m.identity_id
     and x.identity_id in (select dpdp.firm_identities(p_org_id));
  get diagnostics v_n = row_count;
  select offboard_export_days into v_days from dpdp.retention_setting where id = 1;
  v_until := v_now + make_interval(days => coalesce(v_days, 30));
  insert into dpdp.org_offboarding (org_id, export_until, started_by) values (p_org_id, v_until, 'owner')
    on conflict (org_id) do update set state = 'exporting', export_until = excluded.export_until, started_at = v_now, exported_at = null, report = null, started_by = 'owner'
    where dpdp.org_offboarding.state = 'cancelled';
  select export_until into v_until from dpdp.org_offboarding where org_id = p_org_id;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'client_exit', 'The owner ended the engagement; the firm''s access was removed');
  return jsonb_build_object('ok', true, 'firmPeopleRemoved', v_n, 'exportUntil', to_char(v_until, 'YYYY-MM-DD'));
end
$$;

-- The owner can stop a deletion the owner started, before it has happened. The firm's access stays removed.
create or replace function public.dpdp_client_exit_cancel(p_org_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_n integer;
begin
  perform set_config('dpdp.allow_locked', 'on', true);
  v_m := dpdp.require_owner(p_org_id);
  update dpdp.org_offboarding set state = 'cancelled' where org_id = p_org_id and state = 'exporting' and started_by = 'owner';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'There is no deletion of yours to cancel' using errcode = '55000'; end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'client_exit_cancelled', 'The owner cancelled the deletion');
  return jsonb_build_object('ok', true);
end
$$;

-- For the screen, also when payment is due: the organisations the caller owns where an exit is possible or under way.
create or replace function public.dpdp_client_exit_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_identity text := public.dpdp__caller_identity_id();
begin
  if v_identity is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('orgId', q.org_id, 'name', q.name, 'hasFirm', q.has_firm,
            'pendingUntil', case when f.state = 'exporting' then to_char(f.export_until, 'YYYY-MM-DD') end,
            'canCancel', coalesce(f.state = 'exporting' and f.started_by = 'owner', false)) order by q.name), '[]'::jsonb)
    from (select m.org_id, o.name,
            not dpdp.is_firm_own_org(m.org_id) and exists (select 1 from dpdp.membership x where x.org_id = m.org_id and x.state <> 'revoked'
              and x.identity_id <> v_identity and x.identity_id in (select dpdp.firm_identities(m.org_id))) as has_firm
          from dpdp.membership m join dpdp.organisation o on o.id = m.org_id
          where m.identity_id = v_identity and m.state = 'active' and m.level = 'owner') q
    left join dpdp.org_offboarding f on f.org_id = q.org_id
    where q.has_firm or f.state = 'exporting');
end
$$;

-- Every record of the organisation: tables that carry org_id, and tables that hang off them.
create or replace function public.dpdp_client_exit_export(p_org_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_t record;
  v_rows jsonb;
  v_out jsonb := '{}'::jsonb;
  -- link column, and the ids of this organisation that it may point to
  v_links constant text[][] := array[
    ['campaign_id', 'select id from dpdp.consent_campaign where org_id = $1'],
    ['token_id', 'select t.id from dpdp.consent_token t join dpdp.consent_campaign c on c.id = t.campaign_id where c.org_id = $1'],
    ['category_id', 'select id from dpdp.data_category where org_id = $1'],
    ['data_location_id', 'select l.id from dpdp.data_location l join dpdp.data_category c on c.id = l.category_id where c.org_id = $1'],
    ['item_id', 'select id from dpdp.icp_item where org_id = $1'],
    ['membership_id', 'select id from dpdp.membership where org_id = $1'],
    ['obligation_id', 'select id from dpdp.obligation where org_id = $1'],
    ['link_id', 'select id from dpdp.ai_link where org_id = $1'],
    ['proposal_id', 'select id from dpdp.ai_proposal where org_id = $1'],
    ['artefact_id', 'select id from dpdp.artefact where org_id = $1'],
    ['erasure_id', 'select id from dpdp.erasure_request where org_id = $1'],
    ['task_id', 'select id from dpdp.task where org_id = $1'],
    ['group_id', 'select id from dpdp.staff_group where org_id = $1']
  ];
  v_where text;
  i integer;
begin
  perform set_config('dpdp.allow_locked', 'on', true);
  perform dpdp.require_owner(p_org_id);
  if not exists (select 1 from dpdp.org_offboarding f where f.org_id = p_org_id and f.state = 'exporting') then
    raise exception 'There is no open export period for this organisation' using errcode = '55000';
  end if;
  for v_t in
    select t.table_name::text as name,
           exists (select 1 from information_schema.columns c where c.table_schema = 'dpdp' and c.table_name = t.table_name and c.column_name = 'org_id') as has_org
      from information_schema.tables t
     where t.table_schema = 'dpdp' and t.table_type = 'BASE TABLE' and t.table_name not in ('org_offboarding', 'retention_run', 'retention_setting')
     order by t.table_name
  loop
    v_where := null;
    if v_t.has_org then
      v_where := 'x.org_id = $1';
    else
      for i in 1 .. array_length(v_links, 1) loop
        continue when not exists (select 1 from information_schema.columns c where c.table_schema = 'dpdp' and c.table_name = v_t.name and c.column_name = v_links[i][1]);
        continue when to_regclass('dpdp.' || split_part(split_part(v_links[i][2], 'from dpdp.', 2), ' ', 1)) is null;
        v_where := coalesce(v_where || ' or ', '') || format('x.%I in (%s)', v_links[i][1], v_links[i][2]);
      end loop;
    end if;
    continue when v_where is null;
    -- Sign-in and link secrets are not records; they are left out.
    execute format('select coalesce(jsonb_agg(to_jsonb(x) - array(select k from jsonb_object_keys(to_jsonb(x)) k where (k ~ ''token|secret|password'' and k <> ''token_id'') or k = ''code'')), ''[]''::jsonb) from dpdp.%I x where %s', v_t.name, v_where)
      into v_rows using p_org_id;
    if jsonb_array_length(v_rows) > 0 then v_out := v_out || jsonb_build_object(v_t.name, v_rows); end if;
  end loop;
  v_out := v_out || jsonb_build_object(
    'organisation', (select jsonb_agg(to_jsonb(o)) from dpdp.organisation o where o.id = p_org_id),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('membershipId', m.id, 'email', d.primary_email, 'level', m.level, 'state', m.state)), '[]'::jsonb)
                 from dpdp.membership m join dpdp.identity d on d.id = m.identity_id where m.org_id = p_org_id));
  update dpdp.org_offboarding set exported_at = (clock_timestamp() at time zone 'UTC') where org_id = p_org_id and started_by = 'owner';
  return jsonb_build_object('exportedAt', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'tables', v_out);
end
$$;

-- ---------------------------------------------------------------------
-- The retention sweep removes an ended organisation table by table. It leaves alone: the History and security records,
-- everything of the audit trail (and the legal hold itself), money and invoicing records, the acceptance of terms, and
-- consent and notice records. An organisation on legal hold is not touched at all. The organisation row stays, because
-- the records that are kept belong to it. The earlier functions are moved aside once, so that the down file can put them back.
-- ---------------------------------------------------------------------
create or replace function dpdp.retention_kept_tables()
returns text[]
language sql immutable
set search_path = ''
as $$ select array['event', 'access_log', 'daily_seal', 'organisation', 'org_offboarding', 'retention_run', 'retention_setting',
  'icp_run', 'ai_link_call', 'ai_suggestion_vote',
  'audit_org_policy', 'audit_event', 'audit_access_log', 'audit_chain_anchor', 'audit_chain_head_daily', 'audit_deletion_certificate',
  'audit_notice_sent', 'audit_notice_recipient', 'audit_stats_daily',
  'account', 'account_client', 'account_commission', 'subscription', 'payment', 'payment_attempt', 'partner_sale', 'billing_notice_sent',
  'terms_acceptance',
  'consent_campaign', 'principal_group', 'notice_version', 'notice_ack']::text[] $$;
revoke all on function dpdp.retention_kept_tables() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('dpdp.offboard_delete_before_0798(text,boolean)') is null then
    alter function public.dpdp__offboard_delete(text, boolean) set schema dpdp;
    alter function dpdp.dpdp__offboard_delete(text, boolean) rename to offboard_delete_before_0798;
    revoke all on function dpdp.offboard_delete_before_0798(text, boolean) from public, anon, authenticated, app_runtime, service_role;
  end if;
  if to_regprocedure('dpdp.operator_offboard_start_before_0798(text)') is null then
    alter function public.dpdp_operator_offboard_start(text) set schema dpdp;
    alter function dpdp.dpdp_operator_offboard_start(text) rename to operator_offboard_start_before_0798;
    revoke all on function dpdp.operator_offboard_start_before_0798(text) from public, anon, authenticated, app_runtime, service_role;
  end if;
end
$$;

create or replace function public.dpdp__offboard_delete(p_org_id text, p_live boolean)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_pending text[];
  v_next text[];
  v_t text;
  v_n bigint;
  v_counts jsonb := '{}'::jsonb;
  v_kept jsonb := '{}'::jsonb;
  v_pass integer := 0;
  v_progress boolean;
  v_note text := null;
begin
  if dpdp.on_legal_hold(p_org_id) then
    return jsonb_build_object('orgId', p_org_id, 'live', p_live, 'legalHold', true, 'wouldDeleteOrDeleted', '{}'::jsonb, 'note', 'on legal hold: nothing is deleted');
  end if;
  select coalesce(array_agg(c.table_name::text order by c.table_name), '{}'::text[]) into v_pending
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
   where c.table_schema = 'dpdp' and c.column_name = 'org_id' and c.table_name <> all (dpdp.retention_kept_tables());

  foreach v_t in array dpdp.retention_kept_tables() loop
    if exists (select 1 from information_schema.columns c where c.table_schema = 'dpdp' and c.table_name = v_t and c.column_name = 'org_id') then
      execute format('select count(*) from dpdp.%I where org_id = $1', v_t) into v_n using p_org_id;
      v_kept := v_kept || jsonb_build_object(v_t, v_n);
    end if;
  end loop;
  foreach v_t in array v_pending loop
    execute format('select count(*) from dpdp.%I where org_id = $1', v_t) into v_n using p_org_id;
    v_counts := v_counts || jsonb_build_object(v_t, v_n);
  end loop;

  if p_live then
    while coalesce(array_length(v_pending, 1), 0) > 0 and v_pass < 12 loop
      v_pass := v_pass + 1;
      v_progress := false;
      v_next := '{}'::text[];
      foreach v_t in array v_pending loop
        begin
          execute format('delete from dpdp.%I where org_id = $1', v_t) using p_org_id;
          v_progress := true;
        exception when foreign_key_violation then
          v_next := v_next || v_t; -- something still points at it: try again after the others
        end;
      end loop;
      v_pending := v_next;
      exit when not v_progress;
    end loop;
    if coalesce(array_length(v_pending, 1), 0) > 0 then
      v_note := 'not deleted (still referenced): ' || array_to_string(v_pending, ', ');
    end if;
    update dpdp.org_offboarding
       set state = case when coalesce(array_length(v_pending, 1), 0) = 0 then 'deleted' else state end,
           report = jsonb_build_object('deleted', v_counts, 'kept', v_kept, 'organisationRowDeleted', false, 'note', v_note)
     where org_id = p_org_id;
  end if;

  return jsonb_build_object('orgId', p_org_id, 'live', p_live, 'wouldDeleteOrDeleted', v_counts, 'kept', v_kept, 'organisationRowDeleted', false, 'note', v_note);
end
$$;
revoke all on function public.dpdp__offboard_delete(text, boolean) from public, anon, authenticated;

-- The operator's start, as before, and marked as the operator's so that the owner cannot cancel it.
create or replace function public.dpdp_operator_offboard_start(p_org_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v jsonb := dpdp.operator_offboard_start_before_0798(p_org_id);   -- it checks that the caller is the platform operator
begin
  update dpdp.org_offboarding set started_by = 'operator' where org_id = p_org_id and state = 'exporting';
  return v;
end
$$;
revoke all on function public.dpdp_operator_offboard_start(text) from public, anon;
grant execute on function public.dpdp_operator_offboard_start(text) to authenticated, app_runtime;

-- Grants: signed-in people only; each function checks who the caller is.
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.dpdp_icp_erasure_told(text,text,date)', 'public.dpdp_icp_item_extra(text,text,jsonb)', 'public.dpdp_icp_first_reply(text,text)',
    'public.dpdp_icp_breach_notice(text,text,jsonb)', 'public.dpdp_icp_evidence_renewal(text,text,text,date)', 'public.dpdp_icp_followups(text)',
    'public.dpdp_icp_evidence_pack(text)', 'public.dpdp_my_client_risks()', 'public.dpdp_icp_review_sign(text,jsonb)', 'public.dpdp_icp_reviews(text)',
    'public.dpdp_client_exit(text,text)', 'public.dpdp_client_exit_export(text)', 'public.dpdp_client_exit_cancel(text)', 'public.dpdp_client_exit_state()'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, app_runtime', f);
  end loop;
end
$$;

commit;
