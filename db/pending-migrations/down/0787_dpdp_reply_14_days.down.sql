-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.5.0   Change ID: CHG-DPDP-20261224-001
-- Date: 2026-12-24
-- Down for 0787: puts the 0752 function (30 days), the 90-day column default and the saved reply dates back.
-- Rows made after 0787 keep their 14-day date. No request or ticket is deleted.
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
    now(), 30, null, 'dpdp@veridian-aios.com', null, null, left('Asked from the signed-in application. ' || coalesce(v_details, ''), 4096),
    'asked in the application', null, false, false);
  insert into dpdp.person_request (identity_id, kind, details, ticket_no, due_at)
  values (v_id, p_kind, v_details, v_ticket ->> 'ticketNo', now() + interval '30 days')
  returning * into v_req;
  return jsonb_build_object('ok', true, 'ref', v_req.ticket_no, 'dueAt', v_req.due_at);
end
$$;

revoke all on function public.dpdp_request_my_right(text, text) from public, anon;
grant execute on function public.dpdp_request_my_right(text, text) to authenticated;

alter table dpdp.person_request alter column due_at set default now() + interval '90 days';

do $$
begin
  if to_regclass('dpdp.reply_due_before_0787') is not null then
    update dpdp.person_request r set due_at = b.due_at from dpdp.reply_due_before_0787 b where b.source = 'person_request' and b.id = r.id;
    update dpdp.mail_inbound m set due_at = b.due_at from dpdp.reply_due_before_0787 b where b.source = 'mail_inbound' and b.id = m.id;
    drop table dpdp.reply_due_before_0787;
  end if;
end
$$;

commit;
