-- Project: DPDP (P07)   Change ID: CHG-DPDP-20261225-004   Date: 2026-12-25
-- Migration 0799. Apply AFTER 0798. Status: NOT APPLIED to any live database.
--
-- Purpose (docs/dpdp-points-19-37.md): a request form on the published page (19), consent campaigns with owner approval
-- and one link per person (25, 27), and a recorded "I have read it" for the privacy notice (28). Nothing here sends e-mail.
--
-- Rollback: db/pending-migrations/down/0799_dpdp_requests_consent_notice.down.sql
-- Safe to run again.

\set ON_ERROR_STOP on
begin;
-- Give up rather than queue behind running work.
set local lock_timeout = '5s';

-- ---------------------------------------------------------------------
-- Point 19: the reply contact is kept apart from the register and removed when the request is closed.
-- ---------------------------------------------------------------------
create table if not exists dpdp.public_reply_contact (
  ref text primary key,
  org_id text not null references dpdp.organisation (id),
  contact text not null,
  created_at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
alter table dpdp.public_reply_contact enable row level security;
revoke all on table dpdp.public_reply_contact from public, anon, authenticated;

create or replace function dpdp.drop_reply_contact()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(new);
begin
  if coalesce(v_row ->> 'state', 'open') <> 'open' or v_row ->> 'answered_at' is not null then
    delete from dpdp.public_reply_contact where ref = new.ref and org_id = new.org_id;
  end if;
  return new;
end
$$;
revoke all on function dpdp.drop_reply_contact() from public, anon, authenticated;
drop trigger if exists grievance_drop_reply_contact on dpdp.grievance;
create trigger grievance_drop_reply_contact after update on dpdp.grievance for each row execute function dpdp.drop_reply_contact();
drop trigger if exists rights_request_drop_reply_contact on dpdp.rights_request;
create trigger rights_request_drop_reply_contact after update on dpdp.rights_request for each row execute function dpdp.drop_reply_contact();

-- One form of a contact, for requests and for consent links: an e-mail address, or a phone number of 8 to 15 digits.
create or replace function dpdp.is_contact(p text)
returns boolean language sql immutable set search_path = '' as $$
  select p is not null and char_length(p) between 5 and 200 and p !~ '[[:cntrl:]]' and (
    p ~ '^[^@[:space:]<>",;:()\\]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$'
    or (p ~ '^\+?[0-9][0-9 -]*[0-9]$' and char_length(regexp_replace(p, '[^0-9]', '', 'g')) between 8 and 15))
$$;
revoke all on function dpdp.is_contact(text) from public, anon, authenticated;

-- The website's server holds a long random key; the database keeps only its hash. Until the platform owner sets it,
-- the form takes nothing and the website does not show it.
create table if not exists dpdp.public_request_gate (
  id integer primary key default 1 check (id = 1),
  key_sha256 text not null
);
create table if not exists dpdp.public_request_hit (
  org_id text not null references dpdp.organisation (id),
  source text not null,
  at timestamp not null default (clock_timestamp() at time zone 'UTC')
);
create index if not exists public_request_hit_org_at on dpdp.public_request_hit (org_id, at);
alter table dpdp.public_request_gate enable row level security;
alter table dpdp.public_request_hit enable row level security;
revoke all on table dpdp.public_request_gate, dpdp.public_request_hit from public, anon, authenticated;

create or replace function public.dpdp_set_public_request_key(p_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.dpdp__is_platform_admin() then raise exception 'Only the platform owner can do this' using errcode = '42501'; end if;
  if p_key is null then
    delete from dpdp.public_request_gate;
  else
    if char_length(p_key) < 32 then raise exception 'The key must be 32 characters or more' using errcode = '22023'; end if;
    insert into dpdp.public_request_gate (id, key_sha256) values (1, encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
    on conflict (id) do update set key_sha256 = excluded.key_sha256;
  end if;
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.dpdp_set_public_request_key(text) from public, anon;
grant execute on function public.dpdp_set_public_request_key(text) to authenticated;

create or replace function public.dpdp_public_request_ready()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from dpdp.public_request_gate)
$$;
revoke all on function public.dpdp_public_request_ready() from public;
grant execute on function public.dpdp_public_request_ready() to anon, authenticated;

-- p_key: the website's key. p_source: a one-way mark of where the request came from, made by the website.
create or replace function public.dpdp_public_request(p_slug text, p_type text, p_contact text, p_message text, p_key text, p_source text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_org text;
  v_contact text := btrim(coalesce(p_contact, ''));
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_recv timestamp;
  v_ref text;
  v_id text := replace(gen_random_uuid()::text, '-', '');
begin
  if p_key is null or not exists (select 1 from dpdp.public_request_gate g where g.key_sha256 = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')) then
    raise exception 'Only the published page can send this' using errcode = '42501';
  end if;
  if p_source is null or p_source !~ '^[0-9a-f]{64}$' then raise exception 'Only the published page can send this' using errcode = '42501'; end if;
  -- Only a page that is published and readable can take a request.
  if public.dpdp_public_page(p_slug) is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select o.id into v_org from dpdp.organisation o where o.slug = p_slug;
  if v_org is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(p_type, '') not in ('access', 'correction', 'erasure', 'nominee', 'grievance') then return jsonb_build_object('ok', false, 'reason', 'type'); end if;
  if not dpdp.is_contact(v_contact) then return jsonb_build_object('ok', false, 'reason', 'contact'); end if;
  if p_type = 'grievance' and (v_msg is null or char_length(v_msg) < 3 or char_length(v_msg) > 300 or not dpdp.icp_not_contact(v_msg)) then
    return jsonb_build_object('ok', false, 'reason', 'message');
  end if;
  -- One organisation's requests are counted one at a time, so the limits hold. The limits are per source, so that one
  -- sender does not use up what others need. The organisation's daily ceiling stops only repeat senders: a source that
  -- has sent nothing today is still taken, up to a much higher safety limit. Nothing is counted by contact.
  perform pg_advisory_xact_lock(hashtextextended('public_request:' || v_org, 0));
  delete from dpdp.public_request_hit h where h.org_id = v_org and h.at <= v_now - interval '1 day';
  if (select count(*) from dpdp.public_request_hit h where h.org_id = v_org and h.source = p_source and h.at > v_now - interval '1 hour') >= 3
     or (select count(*) from dpdp.public_request_hit h where h.org_id = v_org and h.source = p_source) >= 10
     or (select count(*) from dpdp.public_request_hit h where h.org_id = v_org) >= 2000
     or ((select count(*) from dpdp.public_request_hit h where h.org_id = v_org) >= 200
         and exists (select 1 from dpdp.public_request_hit h where h.org_id = v_org and h.source = p_source)) then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  v_recv := v_now::date::timestamp;
  v_ref := case when p_type = 'grievance' then 'GR-' else 'RR-' end || upper(substr(v_id, 1, 10));
  if p_type = 'grievance' then
    insert into dpdp.grievance (id, org_id, ref, summary, tier, officer_due_at, state, received_at)
    values (v_id, v_org, v_ref, v_msg, 1, v_recv + interval '90 days', 'open', v_recv);
  else
    insert into dpdp.rights_request (id, org_id, ref, kind, arrived_via, received_at, due_at, state)
    values (v_id, v_org, v_ref, p_type, 'portal', v_recv, v_recv + interval '90 days', 'open');
  end if;
  insert into dpdp.public_reply_contact (ref, org_id, contact) values (v_ref, v_org, v_contact);
  insert into dpdp.public_request_hit (org_id, source) values (v_org, p_source);
  perform public.dpdp__append_event(v_org, null, 'Public form', 'public_request', 'A request arrived through the public page', v_ref);
  return jsonb_build_object('ok', true, 'ref', v_ref);
end
$$;
revoke all on function public.dpdp_public_request(text, text, text, text, text, text) from public;
grant execute on function public.dpdp_public_request(text, text, text, text, text, text) to anon, authenticated;

create or replace function public.dpdp_icp_reply_contacts(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.dpdp__icp_member(p_org_id, true);
  return (select coalesce(jsonb_object_agg(c.ref, c.contact), '{}'::jsonb) from dpdp.public_reply_contact c where c.org_id = p_org_id);
end
$$;

-- ---------------------------------------------------------------------
-- Points 25 and 27: consent campaigns. The wording cannot be edited after it is saved; links are made only after the owner approves it.
-- ---------------------------------------------------------------------
alter table dpdp.consent_campaign add column if not exists approved_at timestamp;
alter table dpdp.consent_campaign add column if not exists approved_by text;
-- The register line can be removed while the consent record stays (the retention sweep keeps consent records).
alter table dpdp.consent_campaign add column if not exists item_id text references dpdp.icp_item (id) on delete set null;

create or replace function public.dpdp_consent_campaign_create(p_org_id text, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_text text := btrim(coalesce(p ->> 'noticeText', ''), E' \t\r\n');
  v_label text := btrim(coalesce(p ->> 'audience', ''));
  v_child boolean := coalesce((p ->> 'children')::boolean, false);
  v_item text := nullif(p ->> 'itemId', '');
  v_purposes jsonb := '[]'::jsonb;
  v_one text;
  v_no integer := 0;
  v_version integer;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_group text := replace(gen_random_uuid()::text, '-', '');
  v_notice text := replace(gen_random_uuid()::text, '-', '');
  v_id text := replace(gen_random_uuid()::text, '-', '');
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  if char_length(v_text) < 20 or char_length(v_text) > 5000 then raise exception 'The notice wording must be 20 to 5000 characters' using errcode = '22023'; end if;
  if char_length(v_label) < 2 or char_length(v_label) > 80 or v_label ~ '@' then raise exception 'Say who it is for in 2 to 80 characters' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'purposes') is distinct from 'array' or jsonb_array_length(p -> 'purposes') not between 1 and 8 then raise exception 'List 1 to 8 purposes' using errcode = '22023'; end if;
  for v_one in select btrim(x) from jsonb_array_elements_text(p -> 'purposes') x loop
    if char_length(v_one) < 2 or char_length(v_one) > 160 then raise exception 'Each purpose must be 2 to 160 characters' using errcode = '22023'; end if;
    v_no := v_no + 1;
    v_purposes := v_purposes || jsonb_build_array(jsonb_build_object('key', 'p' || v_no, 'label', v_one));
  end loop;
  if v_item is not null and not exists (select 1 from dpdp.icp_item i where i.id = v_item and i.org_id = p_org_id and i.status = 'active') then
    raise exception 'That register line was not found' using errcode = 'P0002';
  end if;
  perform 1 from dpdp.organisation o where o.id = p_org_id for update;
  select count(*) + 1 into v_version from dpdp.notice_version n where n.org_id = p_org_id and n.doc_kind = 'consent_notice';
  insert into dpdp.principal_group (id, org_id, label) values (v_group, p_org_id, v_label);
  insert into dpdp.notice_version (id, org_id, doc_kind, version, released_on, effective_from, state, body_text)
  values (v_notice, p_org_id, 'consent_notice', v_version::text, v_now::date, v_now, 'saved', v_text);
  insert into dpdp.consent_campaign (id, org_id, group_id, notice_version_id, channel, purposes, principal_is_child, item_id)
  values (v_id, p_org_id, v_group, v_notice, 'link', v_purposes, v_child, v_item);
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'consent_campaign_saved', 'Saved a consent request for approval', v_id);
  return jsonb_build_object('ok', true, 'id', v_id);
end
$$;

create or replace function public.dpdp_consent_campaign_approve(p_org_id text, p_campaign_id text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  v_n integer;
begin
  v_m := dpdp.require_owner(p_org_id);
  update dpdp.consent_campaign set approved_at = (clock_timestamp() at time zone 'UTC'), approved_by = v_m.identity_id
   where id = p_campaign_id and org_id = p_org_id and approved_at is null;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'That consent request was not found or is already approved' using errcode = 'P0002'; end if;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, 'Owner', 'consent_campaign_approved', 'Approved the wording of a consent request', p_campaign_id);
  return jsonb_build_object('ok', true);
end
$$;

-- Returns each link's secret once. Only its hash is stored (0765), and only a hash of the contact. Asking again for a
-- person who has not answered makes a new link and the old one stops working; an answered link is left as it is.
create or replace function public.dpdp_consent_links_issue(p_org_id text, p_campaign_id text, p_contacts text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  c dpdp.consent_campaign;
  t dpdp.consent_token;
  v_one text;
  v_hash text;
  v_token text;
  v_links jsonb := '[]'::jsonb;
  v_skipped integer := 0;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  select * into c from dpdp.consent_campaign x where x.id = p_campaign_id and x.org_id = p_org_id for update;
  if c.id is null then raise exception 'That consent request was not found' using errcode = 'P0002'; end if;
  if c.approved_at is null then raise exception 'The owner has to approve the wording before links are made' using errcode = '55000'; end if;
  if coalesce(array_length(p_contacts, 1), 0) not between 1 and 200 then raise exception 'Give 1 to 200 people at a time' using errcode = '22023'; end if;
  -- Every line is checked before any link is made.
  if exists (select 1 from unnest(p_contacts) x where not dpdp.is_contact(lower(btrim(coalesce(x, ''))))) then
    raise exception 'Each person needs an e-mail address or phone number' using errcode = '22023';
  end if;
  for v_one in select distinct lower(btrim(x)) from unnest(p_contacts) x loop
    v_hash := encode(sha256(convert_to(p_org_id || ':' || v_one, 'UTF8')), 'hex');
    select * into t from dpdp.consent_token k where k.campaign_id = c.id and k.contact_hash = v_hash limit 1;
    if t.id is not null and t.acted_at is not null then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    if t.id is null then
      insert into dpdp.consent_token (id, campaign_id, token, contact_hash, expires_at)
      values (replace(gen_random_uuid()::text, '-', ''), c.id, v_token, v_hash, v_now + interval '30 days');
    else
      update dpdp.consent_token set token = v_token, expires_at = v_now + interval '30 days', opened_at = null where id = t.id;
    end if;
    v_links := v_links || jsonb_build_array(jsonb_build_object('contact', v_one, 'token', v_token));
  end loop;
  perform public.dpdp__append_event(p_org_id, v_m.identity_id, dpdp.icp_actor_label(v_m), 'consent_links_made', 'Made ' || jsonb_array_length(v_links) || ' consent link(s)', p_campaign_id);
  return jsonb_build_object('ok', true, 'links', v_links, 'skipped', v_skipped);
end
$$;

create or replace function public.dpdp_consent_campaigns(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
begin
  v_m := public.dpdp__icp_member(p_org_id, true);
  return jsonb_build_object('isOwner', v_m.level = 'owner', 'campaigns', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'audience', g.label, 'noticeText', n.body_text, 'purposes', (select coalesce(jsonb_agg(p ->> 'label'), '[]'::jsonb) from jsonb_array_elements(c.purposes) p),
      'children', c.principal_is_child, 'itemId', c.item_id, 'approvedOn', to_char(c.approved_at, 'YYYY-MM-DD'),
      'issued', (select count(*) from dpdp.consent_token t where t.campaign_id = c.id),
      'answered', (select count(*) from dpdp.consent_token t where t.campaign_id = c.id and t.acted_at is not null)
    ) order by n.effective_from desc), '[]'::jsonb)
    from dpdp.consent_campaign c join dpdp.principal_group g on g.id = c.group_id join dpdp.notice_version n on n.id = c.notice_version_id
    where c.org_id = p_org_id and c.purposes is not null));
end
$$;

-- ---------------------------------------------------------------------
-- Point 28: who has read which version of the privacy notice text (0776).
-- ---------------------------------------------------------------------
create table if not exists dpdp.notice_ack (
  membership_id text not null,
  notice_version_id text not null,
  org_id text not null references dpdp.organisation (id),
  acked_at timestamp not null default (clock_timestamp() at time zone 'UTC'),
  primary key (membership_id, notice_version_id)
);
alter table dpdp.notice_ack enable row level security;
revoke all on table dpdp.notice_ack from public, anon, authenticated;

create or replace function dpdp.latest_notice(p_org_id text)
returns dpdp.notice_version language sql stable security definer set search_path = '' as $$
  select n.* from dpdp.notice_version n where n.org_id = p_org_id and n.doc_kind = 'dpdp_policy' and n.body_text is not null
   order by n.effective_from desc limit 1
$$;
revoke all on function dpdp.latest_notice(text) from public, anon, authenticated;

create or replace function public.dpdp_notice_state(p_org_id text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  n dpdp.notice_version;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if p_org_id is null or v_m.id is null then raise exception 'Organisation not found' using errcode = 'P0002'; end if;
  n := dpdp.latest_notice(p_org_id);
  if n.id is null then return jsonb_build_object('version', null); end if;
  return jsonb_build_object('version', n.version, 'text', n.body_text,
    'readOn', (select to_char(a.acked_at, 'YYYY-MM-DD') from dpdp.notice_ack a where a.membership_id = v_m.id and a.notice_version_id = n.id));
end
$$;

create or replace function public.dpdp_notice_read(p_org_id text, p_version text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_m dpdp.membership;
  n dpdp.notice_version;
begin
  v_m := public.dpdp__caller_membership(p_org_id);
  if p_org_id is null or v_m.id is null then raise exception 'Organisation not found' using errcode = 'P0002'; end if;
  n := dpdp.latest_notice(p_org_id);
  if n.id is null or n.version is distinct from p_version then raise exception 'The notice has changed. Reload the page and read the new one' using errcode = '55000'; end if;
  insert into dpdp.notice_ack (membership_id, notice_version_id, org_id) values (v_m.id, n.id, p_org_id) on conflict do nothing;
  return jsonb_build_object('ok', true);
end
$$;

-- For the Monday job: the active members who have not read the newest notice.
create or replace function public.dpdp_timer_notice_due(p_org_id text default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(m.id), '[]'::jsonb)
    from dpdp.membership m
    cross join lateral dpdp.latest_notice(m.org_id) n
   where m.state = 'active' and n.id is not null and (p_org_id is null or m.org_id = p_org_id)
     and not exists (select 1 from dpdp.notice_ack a where a.membership_id = m.id and a.notice_version_id = n.id)
$$;
revoke all on function public.dpdp_timer_notice_due(text) from public, anon, authenticated;
grant execute on function public.dpdp_timer_notice_due(text) to service_role;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.dpdp_icp_reply_contacts(text)', 'public.dpdp_consent_campaign_create(text,jsonb)', 'public.dpdp_consent_campaign_approve(text,text)',
    'public.dpdp_consent_links_issue(text,text,text[])', 'public.dpdp_consent_campaigns(text)', 'public.dpdp_notice_state(text)', 'public.dpdp_notice_read(text,text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, app_runtime', f);
  end loop;
end
$$;

commit;
