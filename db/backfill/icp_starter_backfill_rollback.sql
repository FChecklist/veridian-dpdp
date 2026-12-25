-- DPDP-096: undo one run of icp_starter_backfill.sql.
--   psql "$DATABASE_URL" -v run_id=bf-YYYYMMDD -f db/backfill/icp_starter_backfill_rollback.sql
-- It removes ONLY rows that run added and that nobody has used since. A row somebody has confirmed, filled in, classified,
-- answered, decided on or attached something to is KEPT, stays in the run record, and is counted. Safe to run again.
\set ON_ERROR_STOP on
begin;
create temp table bf_undo on commit drop as
  select i.id, i.category_id, r.category_added
  from dpdp.icp_backfill_row r join dpdp.icp_item i on i.id = r.item_id
  where r.run_id = :'run_id'
    and i.status = 'active' and i.source = 'starter'
    and i.where_held is null and i.holder_label is null and i.last_confirmed_week is null and i.classified_at is null
    and i.principal_type is null and i.children is null and i.purpose is null and i.lawful_basis is null
    and i.sensitivity is null and i.retention_days is null and i.retention_note is null and i.recipients is null
    and not exists (select 1 from dpdp.icp_item_answer a where a.item_id = i.id)
    and not exists (select 1 from dpdp.icp_decision d where d.item_id = i.id)
    and not exists (select 1 from dpdp.icp_evidence e where e.item_id = i.id)
    and not exists (select 1 from dpdp.icp_erasure x where x.item_id = i.id);
delete from dpdp.icp_item i using bf_undo u where i.id = u.id;
delete from dpdp.data_category c using bf_undo u
  where c.id = u.category_id and u.category_added and not exists (select 1 from dpdp.data_location l where l.category_id = c.id);
delete from dpdp.icp_backfill_row r using bf_undo u where r.run_id = :'run_id' and r.item_id = u.id;
select count(*) as items_removed from bf_undo;
select count(*) as items_kept_because_used from dpdp.icp_backfill_row where run_id = :'run_id';
commit;
