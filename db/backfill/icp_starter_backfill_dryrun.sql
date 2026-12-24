-- DPDP-048: DRY RUN of the starter-list back-fill for existing organisations. Needs 0774 (0793 for all 12 items). Prints counts only.
-- It adds the rows, runs the rollback that removes ONLY those rows, shows that the count is back, and then
-- ROLLS BACK the whole transaction. Nothing is committed. There is deliberately no committing version here.
\set ON_ERROR_STOP on
begin;
select count(*) as items_before from dpdp.icp_item;
create temp table bf_before on commit drop as select id from dpdp.icp_item;
-- One active member per organisation (the accountant firm, else an owner) is recorded as the creator. No History rows.
create temp table bf_added on commit drop as
  select dpdp.icp_add_starter(m, false) as n
  from dpdp.organisation o
  join lateral (select m.* from dpdp.membership m where m.org_id = o.id and m.state = 'active' and (m.id = o.set_up_by_membership_id or m.level = 'owner')
                order by (m.id = o.set_up_by_membership_id) desc nulls last, m.created_at, m.id limit 1) x on true
  join dpdp.membership m on m.id = x.id;
select count(*) filter (where n > 0) as organisations_to_fill, coalesce(sum(n), 0) as items_to_add from bf_added;
-- How many different names the run adds (12 with 0793, when an organisation has no list yet).
select count(distinct lower(btrim(i.name))) as names_covered from dpdp.icp_item i where not exists (select 1 from bf_before b where b.id = i.id) \gset
\echo names_covered: :names_covered
-- Rollback of a back-fill: only the rows this run added, and the register rows mirrored from them.
create temp table bf_new on commit drop as
  select i.id, i.category_id from dpdp.icp_item i where not exists (select 1 from bf_before b where b.id = i.id);
delete from dpdp.icp_item i using bf_new n where i.id = n.id;
delete from dpdp.data_category c using bf_new n where c.id = n.category_id;
select count(*) as items_after_rollback from dpdp.icp_item;
do $$ begin
  if (select count(*) from dpdp.icp_item) <> (select count(*) from bf_before) then
    raise exception 'ASSERT FAILED: the rollback did not return the starting count';
  end if;
end $$;
rollback;
