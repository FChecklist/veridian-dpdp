-- Assertions for 0765 (consent token stored as a hash only) and 0769 (grievance officer
-- target of 30 days set by the database). Run after 0765_pre_fixture.sql and both migrations.
-- Each check raises an error when it fails; "C:\\Users\\Dell\\AppData\\Local\\snip\\bin\\snip.exe" run -- psql stops at the first one.
\set ON_ERROR_STOP on

-- ---- 0765 -------------------------------------------------------------------
-- An old row: its hash was filled from the plain token, and the plain token is gone.
do $$ begin
  if (select token from dpdp.consent_token where id = 'tok_legacy') is not null then
    raise exception 'ASSERT FAILED: the plain token of an existing row was not cleared';
  end if;
  if (select token_hash from dpdp.consent_token where id = 'tok_legacy') is distinct from encode(sha256(convert_to('legacy-raw-token-aaaa', 'UTF8')), 'hex') then
    raise exception 'ASSERT FAILED: the hash of an existing row is not the SHA-256 of its token';
  end if;
end $$;

-- A new row from a writer that still sends only the plain token: the hash is worked out and the plain value is not stored.
insert into dpdp.consent_token (id, campaign_id, token, contact_hash, expires_at)
  values ('tok_new', 'camp_tok', 'new-raw-token-bbbb', 'ch2', now() + interval '10 days');
do $$ begin
  if (select token from dpdp.consent_token where id = 'tok_new') is not null then
    raise exception 'ASSERT FAILED: a new row stored the plain token';
  end if;
  if (select token_hash from dpdp.consent_token where id = 'tok_new') is distinct from encode(sha256(convert_to('new-raw-token-bbbb', 'UTF8')), 'hex') then
    raise exception 'ASSERT FAILED: a new row has the wrong hash';
  end if;
end $$;

-- An update cannot put a plain token back.
update dpdp.consent_token set token = 'put-back-cccc' where id = 'tok_new';
do $$ begin
  if (select token from dpdp.consent_token where id = 'tok_new') is not null then
    raise exception 'ASSERT FAILED: an update stored a plain token';
  end if;
  if (select token_hash from dpdp.consent_token where id = 'tok_new') is distinct from encode(sha256(convert_to('put-back-cccc', 'UTF8')), 'hex') then
    raise exception 'ASSERT FAILED: the hash was not refreshed from the updated token';
  end if;
end $$;

-- No plain token anywhere in the table, and the readers find a link by the raw value and hand back no token.
do $$
declare
  v_prev jsonb;
  v_ans jsonb;
begin
  if exists (select 1 from dpdp.consent_token where token is not null) then
    raise exception 'ASSERT FAILED: some row still holds a plain token';
  end if;
  v_prev := public.dpdp_parent_consent_preview('legacy-raw-token-aaaa');
  if (v_prev ->> 'ok') is distinct from 'true' then
    raise exception 'ASSERT FAILED: the preview does not open a link by its raw token: %', v_prev;
  end if;
  if position('legacy-raw-token-aaaa' in v_prev::text) > 0 then
    raise exception 'ASSERT FAILED: the preview returned the raw token';
  end if;
  v_ans := public.dpdp_parent_consent('legacy-raw-token-aaaa', 'yes');
  if (v_ans ->> 'ok') is distinct from 'true' or position('legacy-raw-token-aaaa' in v_ans::text) > 0 then
    raise exception 'ASSERT FAILED: the answer call failed or returned the raw token: %', v_ans;
  end if;
  if exists (select 1 from dpdp.event e where position('legacy-raw-token-aaaa' in coalesce(e.summary, '') || coalesce(e.detail, '') || coalesce(e.actor_label, '')) > 0) then
    raise exception 'ASSERT FAILED: the raw token was written to the event table';
  end if;
  if (public.dpdp_parent_consent_preview('not-a-real-token') ->> 'ok') is distinct from 'false' then
    raise exception 'ASSERT FAILED: an unknown token opened';
  end if;
end $$;

-- ---- 0769 -------------------------------------------------------------------
-- The database sets the 30-day target, even when the writer asks for a longer one.
insert into dpdp.grievance (id, org_id, ref, summary, tier, officer_due_at, state, received_at, officer_target_at)
  values ('gr_1', 'org_tok', 'GR-TEST0001', 'Fee receipt missing', 1, timestamp '2026-04-10 00:00', 'open', timestamp '2026-01-10 00:00', timestamp '2027-12-31 00:00');
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_1') is distinct from timestamp '2026-02-09 00:00' then
    raise exception 'ASSERT FAILED: the officer target is not received_at + 30 days (got %)', (select officer_target_at from dpdp.grievance where id = 'gr_1');
  end if;
end $$;
-- Nor can an update stretch it, and the 90-day statutory date is untouched.
update dpdp.grievance set officer_target_at = timestamp '2030-01-01 00:00' where id = 'gr_1';
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_1') is distinct from timestamp '2026-02-09 00:00' then
    raise exception 'ASSERT FAILED: an update changed the officer target';
  end if;
  if (select officer_due_at from dpdp.grievance where id = 'gr_1') is distinct from timestamp '2026-04-10 00:00' then
    raise exception 'ASSERT FAILED: the 90-day statutory date changed';
  end if;
end $$;
-- A grievance sent with no target at all still gets one.
insert into dpdp.grievance (id, org_id, ref, summary, tier, officer_due_at, state, received_at)
  values ('gr_2', 'org_tok', 'GR-TEST0002', 'Late reply', 1, timestamp '2026-04-20 00:00', 'open', timestamp '2026-01-20 00:00');
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_2') is distinct from timestamp '2026-02-19 00:00' then
    raise exception 'ASSERT FAILED: a grievance with no target did not get the 30-day default';
  end if;
end $$;
