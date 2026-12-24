-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.5.0   Change ID: CHG-DPDP-20261224-001
-- Date: 2026-12-24
-- Purpose: the Privacy Notice says "We reply within 14 days. We resolve issues through mutual discussion
--   within 90 days." This makes the database compute the same 14-day REPLY date for a person's own request:
--   1. public.dpdp_request_my_right (live from drizzle/0752, which used 30 days) now uses 14 days, for the
--      request row and for its ticket in the mailbox queue.
--   2. dpdp.person_request.due_at defaults to 14 days (0752 declared 90).
--   3. Requests and tickets still OPEN get their reply date pulled in to arrival + 14 days. The old dates are
--      kept in dpdp.reply_due_before_0787 so the down file can put them back.
--   NOT changed: the 90-day resolution dates (dpdp.grievance.officer_due_at, dpdp.rights_request.due_at,
--   dpdp.icp_* steps) and the 30-day grievance officer target (0769), which nothing shows to anyone.
--
-- STATUS: PROPOSED, NOT APPLIED. The owner runs this file, in one transaction.
\set ON_ERROR_STOP on
begin;

create or replace function public.dpdp_request_my_right(p_kind text, p_details text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := public.dpdp__caller_identity_id();
  v_email text;
  v_details text := nullif(btrim(left(coalesce(p_details, ''), 2000)), '');
  v_open integer;
  v_ticket jsonb;
  v_req dpdp.person_request;
begin
  if v_id is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('access', 'correction', 'erasure') then
    return jsonb_build_object('ok', false, 'reason', 'Choose what you are asking for.');
  end if;
  if p_kind = 'correction' and v_details is null then
    return jsonb_build_object('ok', false, 'reason', 'Please say what is wrong and what it should be.');
  end if;
  select count(*) into v_open from dpdp.person_request r where r.identity_id = v_id and r.state = 'open';
  if v_open >= 5 then
    return jsonb_build_object('ok', false, 'reason', 'You already have several open requests. We will answer them first.');
  end if;
  select i.primary_email into v_email from dpdp.identity i where i.id = v_id;
  v_ticket := public.dpdp_mail_insert_inbound(
    'data_request', v_email, 'Own-data request: ' || p_kind, 'own-right-' || replace(gen_random_uuid()::text, '-', ''),
    now(), 14, null, 'dpdp@veridian-aios.com', null, null, left('Asked from the signed-in application. ' || coalesce(v_details, ''), 4096),
    'asked in the application', null, false, false);
  insert into dpdp.person_request (identity_id, kind, details, ticket_no, due_at)
  values (v_id, p_kind, v_details, v_ticket ->> 'ticketNo', now() + interval '14 days')
  returning * into v_req;
  return jsonb_build_object('ok', true, 'ref', v_req.ticket_no, 'dueAt', v_req.due_at);
end
$$;

revoke all on function public.dpdp_request_my_right(text, text) from public, anon;
grant execute on function public.dpdp_request_my_right(text, text) to authenticated;

alter table dpdp.person_request alter column due_at set default now() + interval '14 days';

create table if not exists dpdp.reply_due_before_0787 (
  source text not null check (source in ('person_request', 'mail_inbound')),
  id text not null,
  due_at timestamptz not null,
  primary key (source, id)
);
alter table dpdp.reply_due_before_0787 enable row level security;
revoke all on dpdp.reply_due_before_0787 from public, anon, authenticated;

insert into dpdp.reply_due_before_0787 (source, id, due_at)
select 'person_request', r.id, r.due_at from dpdp.person_request r
 where r.state = 'open' and r.due_at > r.received_at + interval '14 days'
on conflict do nothing;
update dpdp.person_request set due_at = received_at + interval '14 days'
 where state = 'open' and due_at > received_at + interval '14 days';

insert into dpdp.reply_due_before_0787 (source, id, due_at)
select 'mail_inbound', m.id, m.due_at from dpdp.mail_inbound m
 where m.status <> 'closed' and m.class in ('grievance', 'data_request', 'review') and m.due_at > m.received_at + interval '14 days'
on conflict do nothing;
update dpdp.mail_inbound set due_at = received_at + interval '14 days'
 where status <> 'closed' and class in ('grievance', 'data_request', 'review') and due_at > received_at + interval '14 days';

commit;
