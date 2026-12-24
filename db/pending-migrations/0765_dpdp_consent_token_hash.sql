-- =====================================================================
-- Project: DPDP (P07, VERIDIAN DPDP)   Version: 0.3.0   Change ID: CHG-DPDP-20261221-001
-- Date: 2026-12-21   Batch: BRD batch 1, item 1 (hash the consent-link token)
-- Purpose: store a SHA-256 hash of each consent-link token, not the token
--   itself. The email links already work this way (table dpdp.email_token,
--   0426, column token_hash; hash rule as dpdp.email_token_hash in 0606).
--   A stolen copy of the table then cannot be used to open anyone's link.
--
-- STATUS: PROPOSED, NOT APPLIED. The owner runs this file, in one transaction (below).
--   Fix round 2 (audit M1): the plain token is no longer kept. This file
--   (a) clears the plain token on every existing row once its hash is stored,
--   and (b) adds a trigger so a writer that still sends only the plain token
--   (the minting code in compliance-tracker, not in this repo) has the hash
--   computed and the plain value dropped before the row is written. The raw
--   token is therefore never stored, so the early-apply hazard is gone too.
--   The readers below return no token and log none.
--   Cost: links already sent keep working (their hash is filled first), but
--   the plain token cannot be read back from the database any more.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

-- GUARD: the live project already has this change under other names (trigger
-- consent_token_protect; dpdp.token_sha256(p_plain), which cannot be renamed by
-- "create or replace"). There this file does nothing.
do $guard$
begin
if exists (select 1 from pg_trigger where tgrelid = 'dpdp.consent_token'::regclass and tgname = 'consent_token_protect') then
  raise notice '0765: already applied (consent_token_protect), nothing to do';
  return;
end if;

-- 1. The hash function. Same rule as dpdp.email_token_hash (0606): SHA-256
--    of the raw token, written as 64 hex characters. It is computed inside
--    the database, so the code that checks a link never has to hash by hand.
--    (0752 already calls dpdp.token_sha256; this file is what defines it in
--    the repo. "create or replace" keeps the same meaning if it exists.)
execute $stmt$
create or replace function dpdp.token_sha256(p_raw text)
returns text
language sql immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(p_raw, ''), 'UTF8')), 'hex')
$$;
$stmt$;
execute $stmt$
revoke all on function dpdp.token_sha256(text) from public, anon, authenticated;
$stmt$;

-- 2. The column that holds the hash. It is nullable on purpose: a row
--    written by the old writer has only the plain token until that writer
--    is switched; the trigger in step 3b fills it. The plain token column
--    must now allow null, because it is emptied below (it was NOT NULL).
execute $stmt$
alter table dpdp.consent_token add column if not exists token_hash text;
$stmt$;
execute $stmt$
alter table dpdp.consent_token alter column token drop not null;
$stmt$;

-- 3. Fill the hash for every row that already exists, so links that were
--    sent before this change keep working.
execute $stmt$
update dpdp.consent_token
   set token_hash = dpdp.token_sha256(token)
 where token_hash is null and token is not null;
$stmt$;

-- 3b. From here on the plain token is never stored. The trigger works out the
--    hash from whatever plain token a writer sends, then throws the plain value
--    away before the row is saved. It runs as the function owner so the writer
--    does not need rights on dpdp.token_sha256 (which is not open to public).
execute $stmt$
create or replace function dpdp.consent_token_keep_hash_only()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.token is not null then
    new.token_hash := dpdp.token_sha256(new.token);
    new.token := null;
  end if;
  return new;
end
$$;
$stmt$;
execute $stmt$
revoke all on function dpdp.consent_token_keep_hash_only() from public, anon, authenticated;
$stmt$;
execute $stmt$
drop trigger if exists consent_token_keep_hash_only on dpdp.consent_token;
$stmt$;
execute $stmt$
create trigger consent_token_keep_hash_only
  before insert or update on dpdp.consent_token
  for each row execute function dpdp.consent_token_keep_hash_only();
$stmt$;

-- 3c. Clear the plain token on the rows that exist now (their hash was filled in step 3).
execute $stmt$
update dpdp.consent_token set token = null where token is not null;
$stmt$;

-- 4. One hash, one row. Same idea as email_token_token_hash_unique (0426).
--    Rows with no hash yet (null) do not clash with each other.
execute $stmt$
create unique index if not exists consent_token_token_hash_unique on dpdp.consent_token (token_hash);
$stmt$;

-- 5. The two readers that still looked the link up by the plain token now
--    look it up by hash. Everything else in each function is unchanged
--    (copied from 0725 for the preview and 0609 for the single answer).
--    Single use is unchanged too: a link whose acted_at is set is refused.
execute $stmt$
create or replace function public.dpdp_parent_consent_preview(p_token text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t dpdp.consent_token;
  v_c dpdp.consent_campaign;
  v_n dpdp.notice_version;
  v_org text;
  v_notice jsonb;
  v_purposes jsonb;
begin
  select t.* into v_t from dpdp.consent_token t where t.token_hash = dpdp.token_sha256(coalesce(p_token, ''));
  if v_t.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  select c.* into v_c from dpdp.consent_campaign c where c.id = v_t.campaign_id;
  if v_c.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  -- An expired link can no longer be used to GIVE consent, but it can still show the person their answers and withdraw them.
  if v_t.expires_at < (clock_timestamp() at time zone 'UTC') and v_t.acted_at is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  select n.* into v_n from dpdp.notice_version n where n.id = v_c.notice_version_id;
  select o.name into v_org from dpdp.organisation o where o.id = v_c.org_id;
  if v_t.opened_at is null then
    update dpdp.consent_token set opened_at = (clock_timestamp() at time zone 'UTC') where id = v_t.id;
  end if;
  v_notice := dpdp.consent_notice_text(v_c, v_org);
  select coalesce(jsonb_agg(jsonb_build_object(
    'key', p ->> 'key', 'label', p ->> 'label',
    'answer', (select case when r.granted and r.withdrawn_at is null then 'yes'
                           when exists (select 1 from dpdp.consent_record g where g.token_id = v_t.id and g.purpose_key = r.purpose_key and g.granted and g.recorded_at <= r.recorded_at and g.id <> r.id) then 'withdrawn'
                           else 'no' end
                 from dpdp.consent_record r where r.token_id = v_t.id and r.purpose_key = p ->> 'key' order by r.recorded_at desc, r.id desc limit 1)
  )), '[]'::jsonb) into v_purposes from jsonb_array_elements(dpdp.consent_purposes(v_c)) p;
  return jsonb_build_object(
    'ok', true,
    'orgName', v_org,
    'notice', case when v_n.id is null then null else jsonb_build_object('docKind', v_n.doc_kind, 'version', v_n.version, 'languages', to_jsonb(v_n.languages)) end,
    'openedAt', v_t.opened_at,
    'actedAt', v_t.acted_at,
    'alreadyAnswered', (v_t.acted_at is not null),
    'noticeText', v_notice ->> 'text',
    'noticeSource', v_notice ->> 'source',
    'purposes', v_purposes,
    'principalIsChild', v_c.principal_is_child,
    'guardian', case when v_t.guardian_name is null then null else jsonb_build_object('name', v_t.guardian_name, 'relation', v_t.guardian_relation) end,
    'canWithdraw', (v_t.acted_at is not null)
  );
end
$$;
$stmt$;

execute $stmt$
create or replace function public.dpdp_parent_consent(p_token text, p_answer text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_t dpdp.consent_token;
  v_c dpdp.consent_campaign;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
  v_granted boolean;
begin
  if p_answer is null or p_answer not in ('yes', 'no') then
    return jsonb_build_object('ok', false, 'reason', 'That is not an answer this link can record.');
  end if;
  select t.* into v_t from dpdp.consent_token t where t.token_hash = dpdp.token_sha256(coalesce(p_token, ''));
  if v_t.id is null or v_t.expires_at < v_now then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  select c.* into v_c from dpdp.consent_campaign c where c.id = v_t.campaign_id;
  if v_c.id is null then
    return jsonb_build_object('ok', false, 'reason', 'This link is not valid or has expired');
  end if;
  if v_t.acted_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'This link has already been used. Nothing has changed.');
  end if;
  v_granted := (p_answer = 'yes');
  insert into dpdp.consent_record (id, token_id, purpose_key, granted, notice_version_id, language, recorded_at, withdrawn_at)
  values (replace(gen_random_uuid()::text, '-', ''), v_t.id, 'consent', v_granted, v_c.notice_version_id, 'en', v_now, case when v_granted then null else v_now end);
  update dpdp.consent_token set acted_at = v_now, opened_at = coalesce(opened_at, v_now) where id = v_t.id;
  perform public.dpdp__append_event(v_c.org_id, null, 'A person on a link', 'consent_recorded', 'Recorded 1 answer(s)');
  return jsonb_build_object('ok', true, 'answer', p_answer);
end
$$;
$stmt$;
end
$guard$;

commit;
