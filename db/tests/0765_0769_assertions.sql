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

-- ---- DPDP-014 (2026-12-23): 0769 trigger and the app's database function, together ----------------------------
-- Added to this existing file. It shows, in a real Postgres: the 30-day internal target is set by the database,
-- the 90-day statutory date (officer_due_at) is never touched, and an old row is backfilled correctly.

-- A. The backfill (0769's last statement) on rows that existed before it ran.
do $$
declare
  v_bad int;
begin
  -- gr_old1: the target is received + 30 days (2026-01-31); the 90-day date is still exactly what was written (2026-04-01).
  if (select officer_target_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-01-31 00:00' then
    raise exception 'ASSERT FAILED: backfill gave gr_old1 the target % (expected 2026-01-31)', (select officer_target_at from dpdp.grievance where id = 'gr_old1');
  end if;
  -- gr_old2: no arrival date, so no target can be worked out and none is invented.
  if (select officer_target_at from dpdp.grievance where id = 'gr_old2') is not null then
    raise exception 'ASSERT FAILED: backfill invented a target for a grievance with no arrival date';
  end if;
  -- Every original column of both old rows is exactly as before (officer_due_at above all).
  select count(*) into v_bad
  from zz_pre0769.before b
  join dpdp.grievance g on g.id = b.id
  where row(g.org_id, g.ref, g.summary, g.tier, g.officer_due_at, g.state, g.received_at)
        is distinct from row(b.org_id, b.ref, b.summary, b.tier, b.officer_due_at, b.state, b.received_at);
  if v_bad <> 0 then
    raise exception 'ASSERT FAILED: % old grievance row(s) changed in a column other than officer_target_at', v_bad;
  end if;
  if (select officer_due_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-04-01 00:00' then
    raise exception 'ASSERT FAILED: officer_due_at (90 days) of gr_old1 changed';
  end if;
end $$;

-- B. The trigger fires only on received_at / officer_target_at. Changing the arrival date moves the target
--    by exactly the same amount and still leaves the 90-day date alone. Changing another column changes neither.
update dpdp.grievance set received_at = timestamp '2026-02-01 00:00' where id = 'gr_old1';
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-03-03 00:00' then
    raise exception 'ASSERT FAILED: moving received_at to 2026-02-01 gave the target % (expected 2026-03-03)', (select officer_target_at from dpdp.grievance where id = 'gr_old1');
  end if;
  if (select officer_due_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-04-01 00:00' then
    raise exception 'ASSERT FAILED: moving received_at changed officer_due_at (the trigger must never touch it)';
  end if;
end $$;
update dpdp.grievance set summary = 'Old grievance, summary edited' where id = 'gr_old1';
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-03-03 00:00'
     or (select officer_due_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-04-01 00:00' then
    raise exception 'ASSERT FAILED: editing the summary changed a date';
  end if;
end $$;
-- Clearing the arrival date clears the target (it cannot be worked out) and still leaves officer_due_at alone.
update dpdp.grievance set received_at = null where id = 'gr_old1';
do $$ begin
  if (select officer_target_at from dpdp.grievance where id = 'gr_old1') is not null then
    raise exception 'ASSERT FAILED: a grievance with no arrival date still has a target';
  end if;
  if (select officer_due_at from dpdp.grievance where id = 'gr_old1') is distinct from timestamp '2026-04-01 00:00' then
    raise exception 'ASSERT FAILED: clearing received_at changed officer_due_at';
  end if;
end $$;

-- C. The app's own database function, called the way the app calls it: as app_runtime, signed in as an owner.
--    public.dpdp_icp_request_log (0762) writes officer_due_at = arrival + 90 days and ignores the officerDueOn the browser
--    sends (0769's header says so). The trigger then sets officer_target_at = arrival + 30 days.
insert into dpdp.identity (id, primary_email) values ('id_gr_owner', 'gr-owner@fixture.test');
insert into dpdp.identity_email (id, identity_id, email, is_primary) values ('ie_gr_owner', 'id_gr_owner', 'gr-owner@fixture.test', true);
insert into dpdp.membership (id, identity_id, org_id, level, joined_via, state) values ('m_gr_owner', 'id_gr_owner', 'org_tok', 'owner', 'created', 'active');
select set_config('request.jwt.claims', json_build_object('email', 'gr-owner@fixture.test')::text, false);
set role app_runtime;
select public.dpdp_icp_request_log('org_tok', jsonb_build_object(
  'type', 'grievance', 'receivedOn', to_char((clock_timestamp() at time zone 'UTC')::date - 5, 'YYYY-MM-DD'),
  'summary', 'Fixture grievance sent through the app function',
  'officerDueOn', to_char((clock_timestamp() at time zone 'UTC')::date - 5 + 10, 'YYYY-MM-DD')   -- a SHORTER date than 30 days
)) as logged_a \gset
select set_config('request.jwt.claims', '', false);
reset role;
select (:'logged_a'::jsonb ->> 'ref') as gr_ref_a \gset
-- psql variables are not substituted inside a DO block, so hand the two values over as session settings.
select set_config('zz.gr_ref_a', :'gr_ref_a', false), set_config('zz.logged_a', :'logged_a', false) \gset zz_
do $$
declare
  g record;
  v_logged jsonb := current_setting('zz.logged_a')::jsonb;
  v_ref text := current_setting('zz.gr_ref_a');
begin
  select * into g from dpdp.grievance where ref = v_ref;
  if g.id is null then raise exception 'ASSERT FAILED: the app function did not write a grievance (ref %)', v_ref; end if;
  if g.officer_due_at is distinct from g.received_at + interval '90 days' then
    raise exception 'ASSERT FAILED: officer_due_at is %, expected arrival + 90 days (%)', g.officer_due_at, g.received_at + interval '90 days';
  end if;
  -- The caller asked for a target 10 days out. The database sets 30 days whatever the caller sends, so a shorter date is NOT kept.
  if g.officer_target_at is distinct from g.received_at + interval '30 days' then
    raise exception 'ASSERT FAILED: officer_target_at is %, expected arrival + 30 days (%)', g.officer_target_at, g.received_at + interval '30 days';
  end if;
  -- The returned date is the 90-day statutory one, never the 30-day target.
  if (v_logged ->> 'dueOn') is distinct from to_char(g.received_at + interval '90 days', 'YYYY-MM-DD') then
    raise exception 'ASSERT FAILED: the function returned dueOn %, expected the 90-day date', v_logged ->> 'dueOn';
  end if;
  -- 30 < 90: the internal target is always earlier than the statutory date on every grievance that has both.
  if exists (select 1 from dpdp.grievance where officer_target_at is not null and officer_due_at is not null and officer_target_at >= officer_due_at) then
    raise exception 'ASSERT FAILED: a grievance has an internal target on or after its statutory date';
  end if;
end $$;

-- Clean up the fingerprint schema.
drop schema zz_pre0769 cascade;
