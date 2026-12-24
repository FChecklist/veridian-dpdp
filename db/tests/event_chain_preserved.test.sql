-- Why this file exists: P07 (DPDP), step DPDP-013, 2026-12-23.
-- Owner decision D-EVENT: old History rows (dpdp.event) that carry an e-mail address stay exactly as they
-- are, and a correction is a NEW event, never an edit. This test proves it in a real Postgres:
--   1. Old e-mail rows were seeded BEFORE migrations 0764 to 0769 (event_chain_pre_fixture.sql). After those
--      migrations, the number of rows and the hash of every seeded row are unchanged, and so is every other column.
--   2. The hash chain still checks out (dpdp.icp_chain_check, from 0762).
--   3. One new correction event is appended with the real writer; the chain still checks out, the new row links
--      to the last old row, and the old rows are still unchanged.
--   4. The chain check really would notice an edit (a tamper is made inside a rolled-back sub-step).
--   5. UPDATE and DELETE on dpdp.event, tried as each role that has a login-style role in this database.
--      anon and authenticated must be refused (always checked). app_runtime and service_role are the app's own roles.
--
-- Migration 0770 removes UPDATE, DELETE and TRUNCATE on dpdp.event from app_runtime and service_role, so a write
-- by either is a failure of this file. It also proves that erasure and organisation removal still work.
-- Test database only. Made-up fixtures only (e-mail addresses are on the reserved .test domain).
\set ON_ERROR_STOP on

-- 1. Seeded rows: same number of rows, same hash, same everything.
do $$
declare
  v_seeded int;
  v_now int;
  v_missing int;
  v_changed int;
begin
  select count(*) into v_seeded from zz_chain.seeded;
  select count(*) into v_now from dpdp.event e where e.id in (select id from zz_chain.seeded);
  if v_seeded <> 6 then raise exception 'ASSERT FAILED: expected 6 seeded rows, the fixture holds %', v_seeded; end if;
  if v_now <> v_seeded then
    raise exception 'ASSERT FAILED: seeded rows changed in number (seeded %, still present %)', v_seeded, v_now;
  end if;
  -- per organisation too, so a row cannot move from one chain to the other unnoticed
  if (select count(*) from dpdp.event where org_id = 'org_evchain' and id in (select id from zz_chain.seeded)) <> 4
     or (select count(*) from dpdp.event where org_id = 'org_evchain2' and id in (select id from zz_chain.seeded)) <> 2 then
    raise exception 'ASSERT FAILED: the per-organisation row counts of the seeded rows changed';
  end if;
  -- the hash of every seeded row is unchanged
  select count(*) into v_missing from zz_chain.seeded s
    where not exists (select 1 from dpdp.event e where e.id = s.id and e.hash = s.hash and e.prev_hash is not distinct from s.prev_hash);
  if v_missing <> 0 then raise exception 'ASSERT FAILED: % seeded row(s) have a different hash or link than before 0764 to 0769', v_missing; end if;
  -- and so is every other column (whole row as JSON)
  select count(*) into v_changed from zz_chain.seeded s join dpdp.event e on e.id = s.id where md5(to_jsonb(e)::text) is distinct from s.fp;
  if v_changed <> 0 then raise exception 'ASSERT FAILED: % seeded row(s) differ in some column from before 0764 to 0769', v_changed; end if;
  -- D-EVENT: the old e-mail text is still there. Nothing scrubbed it.
  if (select count(*) from dpdp.event e join zz_chain.seeded s on s.id = e.id
        where position('@fixture.test' in coalesce(e.summary, '') || coalesce(e.actor_label, '') || coalesce(e.detail, '')) > 0) <> 6 then
    raise exception 'ASSERT FAILED: an old e-mail row was rewritten (D-EVENT says historical rows stay unchanged)';
  end if;
end $$;

-- 2. The chain check passes for both organisations, after the migrations.
do $$
declare
  r jsonb;
begin
  r := dpdp.icp_chain_check('org_evchain');
  if (r ->> 'intact') is distinct from 'true' or (r ->> 'events') is distinct from '4' or (r ->> 'checked') is distinct from '4' then
    raise exception 'ASSERT FAILED: the chain of org_evchain is not intact after 0764 to 0769: %', r;
  end if;
  r := dpdp.icp_chain_check('org_evchain2');
  if (r ->> 'intact') is distinct from 'true' or (r ->> 'events') is distinct from '2' then
    raise exception 'ASSERT FAILED: the chain of org_evchain2 is not intact after 0764 to 0769: %', r;
  end if;
end $$;

-- 3. Append ONE correction event with the real writer. It names no e-mail address.
select public.dpdp__append_event('org_evchain', null, 'A correction', 'event_correction',
  'Correction: earlier History rows in this chain name people by e-mail address. They are kept as written; this new entry records the correction.') ;
do $$
declare
  r jsonb;
  v_last_old text;
  n record;
begin
  select e.hash into v_last_old from dpdp.event e
    where e.org_id = 'org_evchain' and e.id in (select id from zz_chain.seeded) order by e.occurred_at desc, e.id desc limit 1;
  select * into n from dpdp.event where org_id = 'org_evchain' and kind = 'event_correction';
  if n.id is null then raise exception 'ASSERT FAILED: the correction event was not written'; end if;
  if (select count(*) from dpdp.event where org_id = 'org_evchain') <> 5 then
    raise exception 'ASSERT FAILED: org_evchain should hold 5 events (4 old + 1 correction), it holds %', (select count(*) from dpdp.event where org_id = 'org_evchain');
  end if;
  if n.prev_hash is distinct from v_last_old then
    raise exception 'ASSERT FAILED: the correction does not link to the last old row (prev % vs %)', n.prev_hash, v_last_old;
  end if;
  if position('@' in coalesce(n.summary, '') || coalesce(n.actor_label, '') || coalesce(n.detail, '')) > 0 then
    raise exception 'ASSERT FAILED: the correction event contains an e-mail address';
  end if;
  r := dpdp.icp_chain_check('org_evchain');
  if (r ->> 'intact') is distinct from 'true' or (r ->> 'events') is distinct from '5' then
    raise exception 'ASSERT FAILED: the chain is not intact after the correction: %', r;
  end if;
  -- the other organisation's chain did not move
  if (select count(*) from dpdp.event where org_id = 'org_evchain2') <> 2 then
    raise exception 'ASSERT FAILED: writing to org_evchain changed org_evchain2';
  end if;
  -- the seeded rows are still byte-for-byte what they were
  if (select count(*) from zz_chain.seeded s join dpdp.event e on e.id = s.id where md5(to_jsonb(e)::text) is distinct from s.fp) <> 0 then
    raise exception 'ASSERT FAILED: appending the correction changed an old row';
  end if;
end $$;

-- 4. The check is not blind: edit an old row inside a sub-step that is always rolled back, and the chain check must say so.
do $$
declare
  r jsonb;
  v_victim text;
  v_detected boolean := false;
begin
  select id into v_victim from zz_chain.seeded where org_id = 'org_evchain' order by occurred_at limit 1;
  begin
    update dpdp.event set summary = summary || ' (edited)' where id = v_victim;
    r := dpdp.icp_chain_check('org_evchain');
    v_detected := (r ->> 'intact') = 'false' and (r ->> 'hashesWrong')::int >= 1;
    raise exception 'zz_undo';   -- always roll the edit back
  exception when others then
    if sqlerrm <> 'zz_undo' then raise; end if;
  end;
  if not v_detected then raise exception 'ASSERT FAILED: the chain check did not notice an edited row'; end if;
  if (select count(*) from zz_chain.seeded s join dpdp.event e on e.id = s.id where md5(to_jsonb(e)::text) is distinct from s.fp) <> 0 then
    raise exception 'ASSERT FAILED: the rolled-back edit was not rolled back';
  end if;
end $$;

-- 5. UPDATE and DELETE on dpdp.event, role by role. The helper tries the statement as the role and ALWAYS undoes it.
--    Result is 'refused:<SQLSTATE>', 'allowed' (a row was changed) or 'no_rows' (allowed but nothing matched).
create function zz_chain.write_outcome(p_role text, p_org text, p_sql text) returns text
language plpgsql as $$
declare
  v_out text;
  v_rows bigint;
begin
  begin
    execute format('set local role %I', p_role);
    perform set_config('app.dpdp_org_id', p_org, true);   -- the organisation app_runtime's row policy checks
    execute p_sql;
    get diagnostics v_rows = row_count;
    v_out := case when v_rows > 0 then 'allowed' else 'no_rows' end;
    raise exception 'zz_undo';
  exception when others then
    if sqlerrm <> 'zz_undo' then v_out := 'refused:' || sqlstate; end if;
  end;
  return v_out;
end
$$;

-- 5a. anon and authenticated hold no grant on dpdp.event: always refused with 42501. This is checked strictly.
do $$
declare
  r text;
  v_org text := 'org_evchain';
  v_target text := (select id from zz_chain.seeded where org_id = 'org_evchain' order by occurred_at limit 1);
begin
  foreach r in array array['anon', 'authenticated'] loop
    if zz_chain.write_outcome(r, v_org, format('update dpdp.event set summary = %L where id = %L', 'x', v_target)) <> 'refused:42501' then
      raise exception 'ASSERT FAILED: UPDATE on dpdp.event was not refused for % (got %)', r,
        zz_chain.write_outcome(r, v_org, format('update dpdp.event set summary = %L where id = %L', 'x', v_target));
    end if;
    if zz_chain.write_outcome(r, v_org, format('delete from dpdp.event where id = %L', v_target)) <> 'refused:42501' then
      raise exception 'ASSERT FAILED: DELETE on dpdp.event was not refused for %', r;
    end if;
  end loop;
end $$;

-- 5b. The app's own roles (0770): UPDATE, DELETE and TRUNCATE are all refused with 42501.
do $$
declare
  r text;
  q text;
  v_out text;
  v_org text := 'org_evchain';
  v_target text := (select id from zz_chain.seeded where org_id = 'org_evchain' order by occurred_at limit 1);
begin
  foreach r in array array['app_runtime', 'service_role'] loop
    foreach q in array array[
      format('update dpdp.event set summary = %L where id = %L', 'x', v_target),
      format('delete from dpdp.event where id = %L', v_target),
      'truncate dpdp.event'] loop
      v_out := zz_chain.write_outcome(r, v_org, q);
      if v_out <> 'refused:42501' then
        raise exception 'ASSERT FAILED: % was not refused for % (got %)', q, r, v_out;
      end if;
    end loop;
    if not (has_table_privilege(r, 'dpdp.event', 'SELECT') and has_table_privilege(r, 'dpdp.event', 'INSERT')) then
      raise exception 'ASSERT FAILED: % lost SELECT or INSERT on dpdp.event', r;
    end if;
  end loop;
end $$;

-- 5c. The two writes that must keep working, inside a sub-step that is always rolled back: erasure clears the actor
-- link, and removing an organisation (as service_role, which has no DELETE on dpdp.event) still removes its events.
do $$
declare
  v_ok boolean := false;
begin
  begin
    insert into dpdp.organisation (id, name, slug, product) values ('org_evdel', 'Org EV Delete Fixture', 'org-ev-delete-fixture', 'firm');
    insert into dpdp.identity (id, primary_email) values ('id_evdel', 'evdel@fixture.test');
    perform public.dpdp__append_event('org_evdel', 'id_evdel', 'A member', 'note_added', 'fixture');
    perform dpdp.erase_person('id_evdel', 'test');
    v_ok := exists (select 1 from dpdp.event where org_id = 'org_evdel' and actor_identity_id is null);
    set local role service_role;
    delete from dpdp.organisation where id = 'org_evdel';
    reset role;
    v_ok := v_ok and not exists (select 1 from dpdp.event where org_id = 'org_evdel');
    raise exception 'zz_undo';
  exception when others then
    if sqlerrm <> 'zz_undo' then raise; end if;
  end;
  if not v_ok then raise exception 'ASSERT FAILED: erasure or organisation removal no longer reaches dpdp.event'; end if;
end $$;

drop function zz_chain.write_outcome(text, text, text);
drop schema zz_chain cascade;
