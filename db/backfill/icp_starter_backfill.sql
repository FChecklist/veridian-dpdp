-- DPDP-096: the COMMITTING back-fill of the starter list for organisations that already exist. Needs 0774 and 0793.
-- Status: NOT RUN. Run it only after the owner approves it, and run icp_starter_backfill_dryrun.sql first.
--   psql "$DATABASE_URL" -v run_id=bf-YYYYMMDD -f db/backfill/icp_starter_backfill.sql
-- The run_id is the rollback id (write it in releases.csv). Undo with icp_starter_backfill_rollback.sql and the same run_id.
-- It records every row it adds, prints counts only, and stops if the run_id was used before. No History rows, no e-mail.
\set ON_ERROR_STOP on
begin;
create table if not exists dpdp.icp_backfill_row (
  run_id text not null,
  item_id text not null,
  category_id text,
  category_added boolean not null,
  added_at timestamptz not null default now(),
  primary key (run_id, item_id)
);
alter table dpdp.icp_backfill_row enable row level security;
revoke all on dpdp.icp_backfill_row from public, anon, authenticated, app_runtime;
select set_config('dpdp.backfill_run', :'run_id', true) as run_id;
do $$ begin
  if btrim(current_setting('dpdp.backfill_run')) = '' then raise exception 'run_id is empty'; end if;
  if exists (select 1 from dpdp.icp_backfill_row where run_id = current_setting('dpdp.backfill_run')) then
    raise exception 'run_id % was already used', current_setting('dpdp.backfill_run');
  end if;
end $$;
create temp table bf_items_before on commit drop as select id from dpdp.icp_item;
create temp table bf_categories_before on commit drop as select id from dpdp.data_category;
-- Same choice of creator as the dry run: the member who set the organisation up, else an owner.
create temp table bf_added on commit drop as
  select dpdp.icp_add_starter(m, false) as n
  from dpdp.organisation o
  join lateral (select m.* from dpdp.membership m where m.org_id = o.id and m.state = 'active' and (m.id = o.set_up_by_membership_id or m.level = 'owner')
                order by (m.id = o.set_up_by_membership_id) desc nulls last, m.created_at, m.id limit 1) x on true
  join dpdp.membership m on m.id = x.id;
insert into dpdp.icp_backfill_row (run_id, item_id, category_id, category_added)
  select :'run_id', i.id, i.category_id, i.category_id is not null and not exists (select 1 from bf_categories_before c where c.id = i.category_id)
  from dpdp.icp_item i where not exists (select 1 from bf_items_before b where b.id = i.id);
select count(*) filter (where n > 0) as organisations_filled, coalesce(sum(n), 0) as items_added from bf_added;
select count(*) as rows_recorded from dpdp.icp_backfill_row where run_id = :'run_id';
commit;
