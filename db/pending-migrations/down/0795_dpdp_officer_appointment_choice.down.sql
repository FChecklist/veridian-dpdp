-- Rollback of 0795: puts the 0777 function back (it keeps the previous value, else 'office_order'). Officer rows are KEPT.
\set ON_ERROR_STOP on
begin;
drop function if exists public.dpdp_save_officer(text, text, text, text, text);

create or replace function public.dpdp_save_officer(p_org_id text, p_name text, p_email text, p_designation text default null)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_m dpdp.membership;
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_des text := nullif(btrim(coalesce(p_designation, '')), '');
  v_keep text;
  v_old dpdp.grievance_officer;
  v_now timestamp := (clock_timestamp() at time zone 'UTC');
begin
  v_m := dpdp.page_editor(p_org_id);
  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    raise exception 'Type the officer''s name (2 to 120 characters)' using errcode = '22023';
  end if;
  -- The account profile's check (0735), and no ? & # % : those would add parameters to the mailto link on the public page.
  if char_length(v_email) > 120 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or v_email ~ '[?&#%]' then
    raise exception 'That e-mail address does not look right' using errcode = '22023';
  end if;
  if v_des is not null and (char_length(v_des) < 2 or char_length(v_des) > 120) then
    raise exception 'The designation must be 2 to 120 characters' using errcode = '22023';
  end if;
  perform 1 from dpdp.organisation o where o.id = v_m.org_id for update;
  select * into v_old from dpdp.grievance_officer g where g.org_id = v_m.org_id and g.superseded_at is null
    order by g.published_since desc limit 1;
  update dpdp.grievance_officer set superseded_at = v_now where org_id = v_m.org_id and superseded_at is null;
  -- A designation not sent (null) is kept only for the SAME person; a new person never gets the old title. Sent empty, it is cleared.
  if p_designation is null and v_old.email = v_email and lower(v_old.person_name) = lower(v_name) then
    v_keep := v_old.designation;
  end if;
  insert into dpdp.grievance_officer (id, org_id, person_name, email, designation, appointment_mode, published_since)
  values (replace(gen_random_uuid()::text, '-', ''), v_m.org_id, v_name, v_email, coalesce(v_des, v_keep),
          coalesce(v_old.appointment_mode, 'office_order'), v_now);
  insert into dpdp.account_profile (org_id, dpo_name, dpo_email, updated_at)
  values (v_m.org_id, v_name, v_email, v_now)
  on conflict (org_id) do update set dpo_name = excluded.dpo_name, dpo_email = excluded.dpo_email, updated_at = excluded.updated_at;
  perform public.dpdp__append_event(v_m.org_id, v_m.identity_id, case when v_m.level = 'owner' then 'Owner' else 'CA firm' end,
    'officer_saved', 'Saved the Grievance Officer details');
  return jsonb_build_object('ok', true);
end
$$;
revoke all on function public.dpdp_save_officer(text, text, text, text) from public, anon;
grant execute on function public.dpdp_save_officer(text, text, text, text) to authenticated, app_runtime;

commit;
