-- =====================================================================
-- Down for 0765 (consent token hash). Project: DPDP (P07)  Version: 0.3.0
-- Change ID: CHG-DPDP-20261221-001   Date: 2026-12-21
-- Purpose: put back the two readers that look a link up by the plain token
--   (the bodies from 0725 and 0609, exactly as they were).
-- Limits, read before running:
--   * This does NOT drop token_hash or dpdp.token_sha256. The functions from
--     0752 (dpdp_parent_consent_v2, dpdp_consent_withdraw) read token_hash,
--     so dropping them would break those links.
--   * The plain token was cleared by the forward file and cannot be restored,
--     and this file leaves the keep-hash-only trigger in place. The plain-token
--     readers below therefore find no link; run this only if you accept that.
--   * Going back is only safe while every link still has its plain token.
--     Once the writer stores only the hash and clears the plain token, the
--     restored readers would not find those links. Do not run this then.
-- =====================================================================
\set ON_ERROR_STOP on
begin;

-- GUARD: the live project already has this change under other names (trigger
-- consent_token_protect; dpdp.token_sha256(p_plain), which cannot be renamed by
-- "create or replace"). There this file does nothing.
do $guard$
begin
if exists (select 1 from pg_trigger where tgrelid = 'dpdp.consent_token'::regclass and tgname = 'consent_token_protect') then
  raise notice 'down/0765: already applied (consent_token_protect), nothing to do';
  return;
end if;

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
  select t.* into v_t from dpdp.consent_token t where t.token = coalesce(p_token, '');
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
  select t.* into v_t from dpdp.consent_token t where t.token = coalesce(p_token, '');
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
