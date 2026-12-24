-- Rollback of 0782. Run 0783 down first. The decision rows and the two columns are dropped; History rows stay.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_decisions(text);
drop function if exists public.dpdp_decision_undo(text, text);
drop function if exists public.dpdp_decision_record(text, text, text, text);
drop function if exists dpdp.icp_live_decision(text);
create or replace function dpdp.icp_item_json(i dpdp.icp_item, p_week date, p_child_answered boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', i.id, 'kind', i.kind, 'name', i.name, 'whereHeld', i.where_held, 'holderLabel', i.holder_label, 'status', i.status, 'source', i.source,
    'firstSeenWeek', to_char(i.first_seen_week, 'YYYY-MM-DD'), 'lastConfirmedWeek', to_char(i.last_confirmed_week, 'YYYY-MM-DD'),
    'principalType', i.principal_type, 'children', i.children, 'purpose', i.purpose, 'lawfulBasis', i.lawful_basis, 'sensitivity', i.sensitivity,
    'retentionDays', i.retention_days, 'retentionNote', i.retention_note, 'recipients', i.recipients,
    'agreementStatus', i.agreement_status, 'agreementRef', i.agreement_ref, 'agreementOn', to_char(i.agreement_on, 'YYYY-MM-DD'),
    'flags', (select coalesce(jsonb_agg(jsonb_build_object('key', f, 'text', dpdp.icp_flag_label(f))), '[]'::jsonb) from unnest(dpdp.icp_item_flags(i, p_week, p_child_answered)) f)
  )
$$;
drop table if exists dpdp.icp_decision;
alter table dpdp.icp_item drop constraint if exists icp_item_disposition_check;
alter table dpdp.icp_item drop column if exists disposition;
alter table dpdp.icp_item drop column if exists disposition_link;
commit;
