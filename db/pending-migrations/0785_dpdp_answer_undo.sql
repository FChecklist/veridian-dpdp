-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261224-003   Date: 2026-12-24
-- Migration 0785 (plan steps DPDP-071). Apply AFTER 0784.
-- Status: NOT APPLIED. The owner applies it to the live database only after approving the PR.
--
-- Purpose: a person can undo their own newest answers within 24 hours. Every change of an answer is kept in a change table, so an undo
-- puts the earlier value back without losing what was said, and writes a new History row. Earlier History rows are unchanged.
--
-- Rollback: db/pending-migrations/down/0785_dpdp_answer_undo.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;

create table if not exists dpdp.icp_answer_change (
  id bigint generated always as identity primary key,
  batch bigint not null,
  membership_id text not null references dpdp.membership (id) on delete cascade,
  item_id text not null references dpdp.icp_item (id) on delete cascade,
  prev_holds boolean,           -- null: there was no answer before
  prev_where text,
  prev_answered_at timestamp,
  new_holds boolean not null,
  new_where text,
  changed_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  undone_at timestamp
);
create index if not exists icp_answer_change_member_idx on dpdp.icp_answer_change (membership_id, id desc);
alter table dpdp.icp_answer_change enable row level security;
revoke all on table dpdp.icp_answer_change from public, anon, authenticated, app_runtime, service_role;

create or replace function dpdp.icp_answer_keep_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('dpdp.undoing', true), '') <> '1' then
    insert into dpdp.icp_answer_change (batch, membership_id, item_id, prev_holds, prev_where, prev_answered_at, new_holds, new_where)
    values (txid_current(), new.membership_id, new.item_id,
      case when tg_op = 'UPDATE' then old.holds end, case when tg_op = 'UPDATE' then old.where_text end,
      case when tg_op = 'UPDATE' then old.answered_at end, new.holds, new.where_text);
  end if;
  return null;
end
$$;
revoke all on function dpdp.icp_answer_keep_change() from public, anon, authenticated, app_runtime;
drop trigger if exists icp_answer_keep_change on dpdp.icp_item_answer;
create trigger icp_answer_keep_change after insert or update on dpdp.icp_item_answer
  for each row execute function dpdp.icp_answer_keep_change();

create or replace function public.dpdp_answers_can_undo(p_org_id text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := dpdp.answer_member(p_org_id);
  return exists (select 1 from dpdp.icp_answer_change c where c.membership_id = v_m.id and c.undone_at is null
                 and c.changed_at > (clock_timestamp() at time zone 'UTC') - interval '24 hours');
end
$$;

create or replace function public.dpdp_answers_undo(p_org_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_c dpdp.icp_answer_change;
  v_batch bigint;
  v_n integer := 0;
begin
  v_m := dpdp.answer_member(p_org_id);
  perform pg_advisory_xact_lock(hashtextextended('dpdp.answer_undo:' || v_m.id, 0));
  select c.batch into v_batch from dpdp.icp_answer_change c
  where c.membership_id = v_m.id and c.undone_at is null
    and c.changed_at > (clock_timestamp() at time zone 'UTC') - interval '24 hours'
  order by c.id desc limit 1;
  if v_batch is null then
    raise exception 'This can no longer be undone' using errcode = '22023';
  end if;
  perform set_config('dpdp.undoing', '1', true);
  for v_c in select c.* from dpdp.icp_answer_change c where c.membership_id = v_m.id and c.batch = v_batch and c.undone_at is null order by c.id desc loop
    if v_c.prev_holds is null then
      delete from dpdp.icp_item_answer where item_id = v_c.item_id and membership_id = v_m.id;
    else
      update dpdp.icp_item_answer set holds = v_c.prev_holds, where_text = v_c.prev_where, answered_at = v_c.prev_answered_at
      where item_id = v_c.item_id and membership_id = v_m.id;
    end if;
    update dpdp.icp_answer_change set undone_at = (clock_timestamp() at time zone 'UTC') where id = v_c.id;
    v_n := v_n + 1;
  end loop;
  perform set_config('dpdp.undoing', '', true);
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'register_answer_undone',
    'Undid the last answers (' || v_n || ' line(s) of the register)');
  return jsonb_build_object('ok', true, 'undone', v_n);
end
$$;

revoke all on function public.dpdp_answers_can_undo(text) from public, anon;
revoke all on function public.dpdp_answers_undo(text) from public, anon;
grant execute on function public.dpdp_answers_can_undo(text) to authenticated, app_runtime;
grant execute on function public.dpdp_answers_undo(text) to authenticated, app_runtime;

commit;
