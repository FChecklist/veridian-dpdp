#!/usr/bin/env bash
# Builds a throwaway Postgres database from the reference DPDP migrations in
# filename order, then the ICP reference files 0761-0763, then applies the
# pending migrations 0764 to 0787, 0790, 0793, 0795, 0797, 0798, 0799, 0800 and 0801, and 0802 on by glob (0806 included) (in number order), and runs the assertion files in db/tests.
#
# This is still a PARTIAL reconstruction, not the live build. The live sequence is
# the global drizzle/ set in FChecklist/compliance-tracker. Two gaps remain:
#   - 0757-0760 do not exist in compliance-tracker main (checked 2026-12-23 at
#     commit 800fc7c); the live numbering simply skips them, so there is nothing
#     to replay.
#   - some live tables came from db:push, which writes no migration file (see
#     0721), so this chain cannot contain them.
# 0761-0763 (the ICP tables and functions) ARE replayed here, from the byte-for-byte
# copies in db/reference-migrations-icp-from-compliance-tracker (DPDP-008 and
# DPDP-012, 2026-12-23). A pass here still does not prove that 0764 applies to the
# live project; the owner's pre-check in docs/invite-approval-deploy-order.md is the
# live check.
#
#   DPDP_TEST_DATABASE_URL=postgres://... db/tests/run-chain.sh         (lean run: also runs the rollback GUARD check)
#   DPDP_TEST_DATABASE_URL=postgres://... db/tests/run-chain.sh full    (adds the rollback round trip and re-apply checks)
#
# Only ever point this at an empty test database. It drops nothing itself,
# but the rollback step in "full" mode removes the 0764 objects.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
mode="${1:-lean}"
db_url="${DPDP_TEST_DATABASE_URL:?set DPDP_TEST_DATABASE_URL to an empty test database}"

psql_run() { psql "$db_url" -v ON_ERROR_STOP=1 -q "$@"; }

# A stock Postgres image has no pg_net or pg_cron. Those two extension lines are
# skipped here; the schema stubs in bootstrap.sql stand in for them.
apply_file() {
  sed -E '/create extension .*pg_(net|cron)/Id' "$1" | psql "$db_url" -v ON_ERROR_STOP=1 -q
}

# The reference copies are not strictly replayable in filename order: 0658 uses
# dpdp__require_platform_admin() inside a SQL-language body before 0658 defines
# it (and 0735 does the same). Body validation is therefore switched off only
# while replaying the reference chain. 0764 is applied with validation on.
replay_reference() {
  { echo "SET check_function_bodies = off;"; sed -E '/create extension .*pg_(net|cron)/Id' "$1"; } \
    | psql "$db_url" -v ON_ERROR_STOP=1 -q
}

echo "== bootstrap (test stand-in for Supabase)"
psql_run -f "$here/bootstrap.sql"

echo "== reference chain (partial copy), in filename order"
count=0
while IFS= read -r f; do
  replay_reference "$f"
  count=$((count + 1))
done < <(find "$root/db/reference-migrations-from-compliance-tracker" -maxdepth 1 -name '*.sql' | LC_ALL=C sort)
echo "applied $count reference files"

# DPDP-012: the ICP tables and functions (0761 to 0763) sit between 0756 and 0764 in the live
# sequence, so they are replayed here, before any pending migration. The count is checked so
# a missing or extra file cannot be skipped without anyone noticing.
echo "== ICP reference files 0761-0763 (copies from compliance-tracker main), in filename order"
icp_count=0
while IFS= read -r f; do
  replay_reference "$f"
  icp_count=$((icp_count + 1))
done < <(find "$root/db/reference-migrations-icp-from-compliance-tracker" -maxdepth 1 -name '*.sql' | LC_ALL=C sort)
if [ "$icp_count" -ne 3 ]; then
  echo "FAIL: expected exactly 3 ICP reference files (0761, 0762, 0763), found $icp_count"
  exit 1
fi
echo "applied $icp_count ICP reference files"
psql_run -f "$here/icp_chain_present.test.sql"

# The live invite-code encryption (not in any reference file), added before old data is written.
echo "== live invite-code encryption (stand-in copied from the live bodies; test vault key)"
psql_run -f "$here/live_invite_encryption.sql"

# P07 step DPDP-009/010/013/016 (2026-12-23): "old" data is written BEFORE the pending migrations run, so the
# assertions can prove that 0764 to 0769 left it alone. Each fixture file says what it writes and why.
echo "== old-data fixtures (written before 0764 to 0769 are applied)"
psql_run -f "$here/0764_pre_fixture.sql"        # DPDP-016: an invite link with no expiry, old members, an old client owner
psql_run -f "$here/event_chain_pre_fixture.sql" # DPDP-013: History rows that carry e-mail addresses
psql_run -f "$here/0766_pre_fixture.sql"        # DPDP-009: Grievance Officer rows before the designation column
# DPDP-010: 0654 only schedules the Monday retry job when pg_cron and pg_net exist, which a stock database lacks. The
# schedule string is read out of the 0654 file here (the line after the job name), so the test starts from the real old value.
retry_before="$(grep -A1 "'dpdp-monday-retry'," "$root/db/reference-migrations-from-compliance-tracker/0654_dpdp_wo015_digest_indexes_self_signup.sql" | tail -1 | sed -E "s/^[[:space:]]*'([^']+)'.*/\1/" || true)"
if [ -z "$retry_before" ]; then
  echo "FAIL: could not read the retry schedule out of 0654"
  exit 1
fi
psql_run -v retry_before="$retry_before" -f "$here/0767_pre_fixture.sql"   # DPDP-010: cron.job before 0767

up="$root/db/pending-migrations/0764_dpdp_invite_pending_approval.sql"
down="$root/db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql"
up768="$root/db/pending-migrations/0768_dpdp_membership_app_runtime_no_write.sql"
down768="$root/db/pending-migrations/down/0768_dpdp_membership_app_runtime_no_write.down.sql"

echo "== 0764 up"
apply_file "$up"

# 0768 removes INSERT, UPDATE and DELETE on dpdp.membership from app_runtime (review
# B5 MJ-6). It is applied after 0764 in both modes, as the owner applies it on the live project.
echo "== 0768 up (app_runtime: no INSERT, UPDATE or DELETE on dpdp.membership)"
apply_file "$up768"

# Fix round 2: 0765 (consent token stored as a hash only) and 0769 (30-day officer target set by the
# database). The fixture first writes an "old" consent link that still holds its plain token, so the
# assertions can prove that 0765 clears it. They are applied twice to prove they can be re-run.
up765="$root/db/pending-migrations/0765_dpdp_consent_token_hash.sql"
up769="$root/db/pending-migrations/0769_dpdp_grievance_officer_target_30_days.sql"
echo "== 0765 and 0769 fixture (an old consent link with its plain token)"
psql_run -f "$here/0765_pre_fixture.sql"
echo "== 0765 up, 0769 up (each applied twice)"
apply_file "$up765"
apply_file "$up765"
apply_file "$up769"
apply_file "$up769"
# DPDP-009 and DPDP-010: 0766 (officer designation) and 0767 (Monday digest 09:00 IST), each applied twice. They are applied on
# this THROWAWAY database only; 0767 is "DO NOT APPLY" for the live project and nothing here changes that.
up766="$root/db/pending-migrations/0766_dpdp_grievance_officer_designation.sql"
up767="$root/db/pending-migrations/0767_dpdp_monday_digest_0900_ist.sql"
# 0765 where the LIVE version is already there (other trigger name, other parameter name): up and down must do nothing.
echo "== 0765 up and down on the live-like state (guard: no-op)"
psql_run -f "$here/0765_live_state.sql"
apply_file "$up765"
psql_run -f "$root/db/pending-migrations/down/0765_dpdp_consent_token_hash.down.sql"
psql_run -f "$here/0765_live_state_check.sql"
apply_file "$up765"
echo "== 0766 up, 0767 up (each applied twice)"
apply_file "$up766"
apply_file "$up766"
# 0767 stops unless the approval variable is passed (throwaway database only).
for _ in 1 2; do psql_run -v owner_approved_0767=1 -f "$up767"; done
# 0770: app_runtime and service_role may not change or delete History rows (D-EVENT). Applied twice.
up770="$root/db/pending-migrations/0770_dpdp_event_append_only.sql"
down770="$root/db/pending-migrations/down/0770_dpdp_event_append_only.down.sql"
echo "== 0770 up (dpdp.event is append-only for the app roles)"
apply_file "$up770"
apply_file "$up770"
# 0771: nineteen functions stop writing e-mail addresses into new History rows. Applied twice.
up771="$root/db/pending-migrations/0771_dpdp_events_without_email.sql"
down771="$root/db/pending-migrations/down/0771_dpdp_events_without_email.down.sql"
echo "== 0771 up (no e-mail address in new History rows)"
apply_file "$up771"
apply_file "$up771"
# 0772: owner invite state and the dry-run record of the invite e-mail. Applied twice.
up772="$root/db/pending-migrations/0772_dpdp_owner_invite_state.sql"
down772="$root/db/pending-migrations/down/0772_dpdp_owner_invite_state.down.sql"
echo "== 0772 up (owner invite state)"
apply_file "$up772"
apply_file "$up772"
# An organisation that exists before 0774, for the back-fill dry run.
psql_run -f "$here/0774_pre_fixture.sql"
# 0773: contact type. Applied twice.
up773="$root/db/pending-migrations/0773_dpdp_contact_kind.sql"
down773="$root/db/pending-migrations/down/0773_dpdp_contact_kind.down.sql"
echo "== 773 up"
apply_file "$up773"
apply_file "$up773"
# 0774: starter list at creation. Applied twice.
up774="$root/db/pending-migrations/0774_dpdp_icp_starter_at_creation.sql"
down774="$root/db/pending-migrations/down/0774_dpdp_icp_starter_at_creation.down.sql"
echo "== 774 up"
apply_file "$up774"
apply_file "$up774"
# 0775: recipient groups. Applied twice.
up775="$root/db/pending-migrations/0775_dpdp_recipient_groups.sql"
down775="$root/db/pending-migrations/down/0775_dpdp_recipient_groups.down.sql"
echo "== 775 up"
apply_file "$up775"
apply_file "$up775"
# 0776 to 0778: policy text, Grievance Officer, public page. Applied twice.
pp=(0776_dpdp_policy_text 0777_dpdp_save_officer 0778_dpdp_public_page)
for m in "${pp[@]}"; do
  echo "== $m up"
  apply_file "$root/db/pending-migrations/$m.sql"
  apply_file "$root/db/pending-migrations/$m.sql"
done
# 0779 to 0781: per-person answers, the e-mail answer link, My clients pending-since. Applied twice.
an=(0779_dpdp_icp_item_answer 0780_dpdp_answer_link 0781_dpdp_my_clients_pending_since)
for m in "${an[@]}"; do
  echo "== $m up"
  apply_file "$root/db/pending-migrations/$m.sql"
  apply_file "$root/db/pending-migrations/$m.sql"
done
echo "== 0765 and 0769 assertions"
psql_run -f "$here/0765_0769_assertions.sql"
echo "== 0766 assertions (designation column)"
psql_run -f "$here/0766_assertions.sql"
echo "== 0767 assertions (Monday digest and retry schedules, legal-clock job unchanged)"
psql_run -f "$here/0767_assertions.sql"

# Rollback GUARD check, in BOTH modes (B3-M2). Before this, it ran only in full
# mode, so a lean run never proved that the down file stops on pending rows.
# The fixture makes codes for the rollback to act on (one expired, one live).
echo "== rollback fixture (expired and live codes)"
psql_run -f "$here/0764_rollback_fixture.sql"

# The guard must stop the rollback while pending rows exist, with SQLSTATE P0001.
# VERBOSITY verbose makes psql print the SQLSTATE in front of the message. The
# down file sets ON_ERROR_STOP itself; -v ON_ERROR_STOP=1 is passed as well.
echo "== rollback guard (pending rows must stop the rollback with P0001)"
psql_run -f "$here/0764_rollback_guard_fixture.sql"
guard_err="$(mktemp)"
if { echo '\set VERBOSITY verbose'; cat "$down"; } \
    | psql "$db_url" -v ON_ERROR_STOP=1 -q >/dev/null 2>"$guard_err"; then
  echo "FAIL: the rollback ran while pending rows existed"
  exit 1
fi
if ! grep -q 'ERROR:  P0001: Rollback stopped' "$guard_err"; then
  cat "$guard_err"
  echo "FAIL: the rollback did not stop with SQLSTATE P0001"
  exit 1
fi
echo "guard stopped the rollback with P0001, as expected"
psql_run -f "$here/0764_rollback_guard_clear.sql"

if [ "$mode" = "full" ]; then
  echo "== 0781, 0780, 0779 down, then up again (rollback round trip)"
  for m in 0781_dpdp_my_clients_pending_since 0780_dpdp_answer_link 0779_dpdp_icp_item_answer; do
    psql_run -f "$root/db/pending-migrations/down/$m.down.sql"
  done
  for m in "${an[@]}"; do apply_file "$root/db/pending-migrations/$m.sql"; done
  # 0781 replaces dpdp_my_clients, so it comes off before 0772 down and goes back after 0772 up.
  psql_run -f "$root/db/pending-migrations/down/0781_dpdp_my_clients_pending_since.down.sql"
  echo "== 0775, 0774, 0773 down, then up again (rollback round trip)"
  psql_run -f "$down775"
  psql_run -f "$down774"
  psql_run -f "$down773"
  apply_file "$up773"
  apply_file "$up774"
  apply_file "$up775"
  echo "== 0772 down, then up again (rollback round trip)"
  psql_run -f "$down772"
  psql_run -c "do \$\$ begin if exists (select 1 from information_schema.columns where table_schema = 'dpdp' and table_name = 'membership' and column_name = 'invite_state') then raise exception 'ASSERT FAILED: invite_state still there'; end if; end \$\$"
  apply_file "$up772"
  apply_file "$root/db/pending-migrations/0781_dpdp_my_clients_pending_since.sql"
  echo "== 0764 down (rollback round trip)"
  psql_run -f "$down"
  psql_run -f "$here/0764_rollback_checks.sql"
  # 0768 down restores the 0415 grant (INSERT, UPDATE, DELETE); the check file fails if one is missing.
  echo "== 0768 down (rollback round trip)"
  psql_run -f "$down768"
  psql_run -f "$here/0768_rollback_checks.sql"
  echo "== 0770 down, then up again (rollback round trip)"
  psql_run -f "$down770"
  psql_run -f "$here/0770_rollback_checks.sql"
  apply_file "$up770"
  echo "== 0771 down, then up again (rollback round trip)"
  psql_run -f "$down771"
  apply_file "$up771"
  echo "== 0764 up again (idempotency: applied twice)"
  apply_file "$up"
  apply_file "$up"
  echo "== 0768 up again (idempotency: applied twice)"
  apply_file "$up768"
  apply_file "$up768"
  apply_file "$up771"
  apply_file "$up774"
fi

# The no-e-mail check at the end looks at every History row written from here on. It starts after the rollback round trip,
# because with 0764 rolled back the old join function writes an e-mail address again (kind membership_joined).
psql_run -c "create table public.zz_after_0771 as select (clock_timestamp() at time zone 'UTC') as at"
echo "== 0764 assertions"
psql_run -f "$here/0764_invite_pending_approval.test.sql"
echo "PASS: 0764 assertions ($mode)"

# These two run AFTER the 0764 assertions: some of the paths they exercise write e-mail addresses into History rows,
# and the 0764 assertions check that 0764's own events carry none.
echo "== History chain preserved across 0764 to 0769 (DPDP-013)"
psql_run -f "$here/event_chain_preserved.test.sql"
echo "== 0768: every dpdp.membership write path still works as app_runtime (DPDP-015)"
psql_run -f "$here/0768_write_paths.test.sql"
echo "== 0772: owner invite state, allowlist and dry run (DPDP-025, DPDP-026)"
psql_run -f "$here/0772_owner_invite_state.test.sql"
echo "== 0771: no History writer puts an e-mail address into a new row (F-2)"
psql_run -f "$here/0771_no_email_in_events.test.sql"
echo "== 0773 to 0775: contact type, starter list, recipient groups (DPDP-029, 031, 046, 047, 049, 050)"
psql_run -f "$here/0773_0775_contact_groups.test.sql"
echo "== starter back-fill dry run (DPDP-048): counts only, nothing committed"
psql_run -f "$root/db/backfill/icp_starter_backfill_dryrun.sql"
psql_run -c "do \$\$ begin if exists (select 1 from dpdp.icp_item where org_id = 'org_bf') then raise exception 'ASSERT FAILED: the dry run wrote rows'; end if; end \$\$"
echo "== 0776 to 0778: policy, officer, public page (DPDP-032, 034, 036, 038, 040, 041, 042)"
psql_run -f "$here/0776_0778_policy_officer_page.test.sql"
echo "== 0779 to 0781: per-person answers and the answer link (DPDP-051, 053, 056, 057, 058)"
psql_run -f "$here/0779_0781_answers.test.sql"
echo "== officer back-fill dry run (DPDP-039): counts only"
dry="$(psql "$db_url" -v ON_ERROR_STOP=1 -f "$root/db/backfill/officer_backfill_dryrun.sql")"
echo "$dry"
if echo "$dry" | grep -q '@'; then echo "FAIL: the dry run printed an address"; exit 1; fi
echo "== 0778, 0777, 0776 down, then up again (both modes, over the test rows)"
for m in 0778_dpdp_public_page 0777_dpdp_save_officer 0776_dpdp_policy_text; do
  psql_run -f "$root/db/pending-migrations/down/$m.down.sql"
done
psql_run -c "do \$\$ begin if to_regprocedure('public.dpdp_public_page(text)') is not null or to_regclass('dpdp.public_page_switch') is not null then raise exception 'ASSERT FAILED: 0778 down left something'; end if; end \$\$"
for m in "${pp[@]}"; do apply_file "$root/db/pending-migrations/$m.sql"; done
psql_run -c "do \$\$ begin if exists (select 1 from dpdp.public_page_switch where enabled) then raise exception 'ASSERT FAILED: switch on after re-apply'; end if; end \$\$"
# 0782 to 0786: decisions, own history, answer undo, e-mail record. Applied here, after the older assertion files, because
# 0771's test lists every History writer as of 0781. Applied twice.
dh=(0782_dpdp_decision_record 0783_dpdp_decision_email 0784_dpdp_own_history 0785_dpdp_answer_undo 0786_dpdp_email_log)
for m in "${dh[@]}"; do
  echo "== $m up"
  apply_file "$root/db/pending-migrations/$m.sql"
  apply_file "$root/db/pending-migrations/$m.sql"
done
echo "== 0782 to 0786: decisions, history, undo, e-mail record (DPDP-060, 061, 063, 064, 065, 066, 067, 071, 072)"
psql_run -f "$here/0782_0786_decisions_history.test.sql"
echo "== four weeks with stubs (DPDP-068)"
psql "$db_url" -v ON_ERROR_STOP=1 -q -f "$here/0782_four_weeks.test.sql"
echo "== 0786 to 0782 down, then up again (both modes, over the test rows)"
for ((i=${#dh[@]}-1; i>=0; i--)); do
  psql_run -f "$root/db/pending-migrations/down/${dh[$i]}.down.sql"
done
psql_run -c "do \$\$ begin if to_regclass('dpdp.icp_decision') is not null or to_regprocedure('public.dpdp_my_history(text,integer)') is not null then raise exception 'ASSERT FAILED: down left something'; end if; end \$\$"
for m in "${dh[@]}"; do apply_file "$root/db/pending-migrations/$m.sql"; done
# 0787: the 14-day reply date. Old rows first, then up (twice), assertions, down, up again.
up787="$root/db/pending-migrations/0787_dpdp_reply_14_days.sql"
down787="$root/db/pending-migrations/down/0787_dpdp_reply_14_days.down.sql"
echo "== 0787 old rows, up (twice), assertions, down, up again"
psql_run -f "$here/0787_pre_fixture.sql"
apply_file "$up787"
apply_file "$up787"
psql_run -f "$here/0787_reply_14_days.test.sql"
psql_run -f "$down787"
psql_run -c "do \$\$ begin if to_regclass('dpdp.reply_due_before_0787') is not null or (select due_at from dpdp.person_request where id = 'pr_r14_open') <> '2026-01-31+00'::timestamptz then raise exception 'ASSERT FAILED: 0787 down'; end if; end \$\$"
apply_file "$up787"
# 0790: the platform owner's yes per organisation for the public page. Applied twice; the journey below runs with it.
ap="$root/db/pending-migrations/0790_dpdp_public_page_approval.sql"
apdown="$root/db/pending-migrations/down/0790_dpdp_public_page_approval.down.sql"
echo "== 0790 up, down, up (applied twice)"
apply_file "$ap"
apply_file "$ap"
psql_run -f "$apdown"
psql_run -c "do \$\$ begin if to_regclass('dpdp.public_page_approval') is not null or to_regprocedure('public.dpdp_set_public_page_approval(text,boolean)') is not null or to_regprocedure('public.dpdp_public_page(text)') is null or exists (select 1 from dpdp.public_page where is_live) then raise exception 'ASSERT FAILED: 0790 down'; end if; end \$\$"
apply_file "$ap"
echo "== 0790: per-organisation approval of the public page (DPDP-045)"
psql_run -f "$here/0790_public_page_approval.test.sql"
# 0793: all 12 starter items. Applied here, after the 0773 to 0775 assertions, which check the 0774 counts.
up793="$root/db/pending-migrations/0793_dpdp_icp_starter_all_12.sql"
echo "== 0793 up (twice), down, up again (both modes)"
apply_file "$up793"
apply_file "$up793"
psql_run -f "$root/db/pending-migrations/down/0793_dpdp_icp_starter_all_12.down.sql"
apply_file "$up793"
echo "== starter back-fill dry run with 0793: all 12 names covered, nothing committed"
bf="$(psql "$db_url" -v ON_ERROR_STOP=1 -f "$root/db/backfill/icp_starter_backfill_dryrun.sql")"
echo "$bf"
if ! echo "$bf" | grep -qx 'names_covered: 12'; then echo "FAIL: the back-fill dry run does not cover all 12"; exit 1; fi
psql_run -c "do \$\$ begin if exists (select 1 from dpdp.icp_item where org_id = 'org_bf') then raise exception 'ASSERT FAILED: the dry run wrote rows'; end if; end \$\$"
echo "== 0793: all 12 starter items at creation (DPDP-046, 047, 048)"
psql_run -f "$here/0793_starter_all_12.test.sql"
echo "== DPDP-096: committing back-fill, its rollback (keeps a used row), and no second use of a run id"
psql_run -c "insert into dpdp.organisation (id, name, slug, product) values ('org_bfc', 'BFC Firm', 'bfc-firm', 'firm');
  insert into dpdp.identity (id, primary_email) values ('id_bfc', 'bfc@fixture.test');
  insert into dpdp.membership (id, identity_id, org_id, level, joined_via) values ('m_bfc', 'id_bfc', 'org_bfc', 'owner', 'created')"
psql_run -v run_id=bf-test -f "$root/db/backfill/icp_starter_backfill.sql"
psql_run -v step=filled -f "$here/starter_backfill.test.sql"
if psql_run -v run_id=bf-test -f "$root/db/backfill/icp_starter_backfill.sql" >/dev/null 2>&1; then echo "FAIL: a run id was used twice"; exit 1; fi
psql_run -c "update dpdp.icp_item set where_held = 'Office' where org_id = 'org_bfc' and name = 'CCTV'"
psql_run -v run_id=bf-test -f "$root/db/backfill/icp_starter_backfill_rollback.sql"
psql_run -v step=undone -f "$here/starter_backfill.test.sql"
psql_run -v run_id=bf-test -f "$root/db/backfill/icp_starter_backfill_rollback.sql"
psql_run -v step=undone -f "$here/starter_backfill.test.sql"
# 0795: the appointment type is chosen by the user. After the 0776 to 0778 round trip, so 0777 is not re-applied over it. Applied twice.
am=0795_dpdp_officer_appointment_choice
echo "== $am up"
apply_file "$root/db/pending-migrations/$am.sql"
apply_file "$root/db/pending-migrations/$am.sql"
echo "== 0795: Grievance Officer appointment type"
psql_run -f "$here/0795_officer_appointment_choice.test.sql"
echo "== 0795 down, then up again"
psql_run -f "$root/db/pending-migrations/down/$am.down.sql"
psql_run -c "do \$\$ begin if to_regprocedure('public.dpdp_save_officer(text,text,text,text)') is null or to_regprocedure('public.dpdp_save_officer(text,text,text,text,text)') is not null then raise exception 'ASSERT FAILED: 0795 down'; end if; end \$\$"
apply_file "$root/db/pending-migrations/$am.sql"
# 0797: wording only. Applied after every function it rewords; the journey below runs with it.
w="$root/db/pending-migrations/0797_dpdp_plain_wording.sql"
echo "== 0797 up (twice), down, up again"
apply_file "$w"
apply_file "$w"
psql_run -f "$root/db/pending-migrations/down/0797_dpdp_plain_wording.down.sql"
apply_file "$w"
psql_run -f "$here/0797_plain_wording.test.sql"
# 0798: points 21, 23, 24, 27 and 30 to 37. Up twice, down, up again, then its own assertions.
p8="$root/db/pending-migrations/0798_dpdp_points_records.sql"
echo "== 0798 up (twice), down, up again"
apply_file "$p8"
apply_file "$p8"
psql_run -f "$root/db/pending-migrations/down/0798_dpdp_points_records.down.sql"
apply_file "$p8"
psql_run -f "$here/0798_points_records.test.sql"
echo "== 0798 down with an ending of each kind under way: the owner's is cancelled, the operator's is not; then up again"
psql_run -c "insert into dpdp.org_offboarding (org_id, export_until, started_by) values ('zz_down_owner', now(), 'owner'), ('zz_down_op', now(), 'operator')"
psql_run -f "$root/db/pending-migrations/down/0798_dpdp_points_records.down.sql"
psql_run -c "do \$\$ begin if (select state from dpdp.org_offboarding where org_id = 'zz_down_owner') <> 'cancelled' or (select state from dpdp.org_offboarding where org_id = 'zz_down_op') <> 'exporting' or to_regprocedure('public.dpdp__offboard_delete(text,boolean)') is null or array_length(dpdp.retention_kept_tables(), 1) <> 7 then raise exception 'ASSERT FAILED: 0798 down'; end if; end \$\$"
psql_run -c "delete from dpdp.org_offboarding where org_id in ('zz_down_owner', 'zz_down_op')"
apply_file "$p8"
# 0799: points 19, 25, 27 and 28. Up twice, down, up again, then its own assertions.
p9="$root/db/pending-migrations/0799_dpdp_requests_consent_notice.sql"
echo "== 0799 up (twice), down, up again"
apply_file "$p9"
apply_file "$p9"
psql_run -f "$root/db/pending-migrations/down/0799_dpdp_requests_consent_notice.down.sql"
apply_file "$p9"
psql_run -f "$here/0799_requests_consent_notice.test.sql"
echo "== 0799 down keeps the removal of a reply contact on close, then up again"
psql_run -f "$root/db/pending-migrations/down/0799_dpdp_requests_consent_notice.down.sql"
psql_run -c "do \$\$ begin if (select count(*) from pg_trigger where tgname in ('grievance_drop_reply_contact', 'rights_request_drop_reply_contact')) <> 2 or to_regprocedure('public.dpdp_icp_reply_contacts(text)') is null or to_regprocedure('public.dpdp_consent_campaigns(text)') is not null then raise exception 'ASSERT FAILED: 0799 down'; end if; end \$\$"
apply_file "$p9"
# 0800: what an ended organisation leaves behind. Up twice, down, up again, then its own assertions.
p10="$root/db/pending-migrations/0800_dpdp_offboarding_followup.sql"
echo "== 0800 up (twice), down, up again"
apply_file "$p10"
apply_file "$p10"
psql_run -f "$root/db/pending-migrations/down/0800_dpdp_offboarding_followup.down.sql"
apply_file "$p10"
psql_run -f "$here/0800_offboarding_followup.test.sql"
# 0801: billing after a cancelled ending. Up twice, down, up again, then its own assertions.
p11="$root/db/pending-migrations/0801_dpdp_billing_after_exit.sql"
echo "== 0801 up (twice), down, up again"
apply_file "$p11"
apply_file "$p11"
psql_run -f "$root/db/pending-migrations/down/0801_dpdp_billing_after_exit.down.sql"
apply_file "$p11"
psql_run -f "$here/0801_billing_after_exit.test.sql"
echo "== 0801 down undoes a waiting ending, then up again"
psql_run -f "$root/db/pending-migrations/down/0801_dpdp_billing_after_exit.down.sql"
psql_run -c "do \$\$ declare v text; begin select id into v from dpdp.organisation where name = 'Rollback Client'; if (select state from dpdp.org_offboarding where org_id = v) <> 'cancelled' or exists (select 1 from dpdp.membership where org_id = v and state = 'revoked') or to_regprocedure('public.dpdp_client_exit(text,text)') is null or dpdp.org_billing_state(v) <> 'LOCKED' then raise exception 'ASSERT FAILED: 0801 down'; end if; end \$\$"
apply_file "$p11"
echo "== with 0801 applied, the earlier files refuse to run again or to roll back"
for f in "$p8" "$p10" "$root/db/pending-migrations/down/0798_dpdp_points_records.down.sql" "$root/db/pending-migrations/down/0800_dpdp_offboarding_followup.down.sql"; do
  if apply_file "$f" >/dev/null 2>&1; then echo "FAIL: $f ran with a later step applied"; exit 1; fi
done
psql_run -c "do \$\$ begin if to_regprocedure('dpdp.client_exit_before_0801(text,text)') is null or position('undo_exit' in pg_get_functiondef('dpdp.offboarding_ends_firm_client()'::regprocedure)) = 0 or to_regprocedure('public.dpdp_client_exit_cancel(text)') is null then raise exception 'ASSERT FAILED: a refused file changed something'; end if; end \$\$"
# Steps from 0802 on: each applied twice, rolled back, applied again, then its own assertions (a test file of the same name).
for m in "$root"/db/pending-migrations/080[2-9]_*.sql "$root"/db/pending-migrations/081[0-9]_*.sql; do
  [ -e "$m" ] || continue
  n="$(basename "$m" .sql)"
  echo "== $n up (twice), down, up again, assertions"
  apply_file "$m"
  apply_file "$m"
  psql_run -f "$root/db/pending-migrations/down/$n.down.sql"
  apply_file "$m"
  if [ -e "$here/$n.test.sql" ]; then psql_run -f "$here/$n.test.sql"; fi
done
if [ -e "$root/db/pending-migrations/0803_dpdp_change_firm.sql" ]; then
  echo "== with 0802 and 0803 applied, 0800 and 0801 refuse to roll back"
  for f in "$root/db/pending-migrations/down/0800_dpdp_offboarding_followup.down.sql" "$root/db/pending-migrations/down/0801_dpdp_billing_after_exit.down.sql"; do
    if apply_file "$f" >/dev/null 2>&1; then echo "FAIL: $f ran with a later step applied"; exit 1; fi
  done
fi
if [ -e "$root/db/pending-migrations/0805_dpdp_price_settings.sql" ]; then
  echo "== with 0805 applied, 0802 and 0803 refuse to roll back or run again"
  for f in "$root/db/pending-migrations/down/0802_dpdp_client_never_billed.down.sql" "$root/db/pending-migrations/down/0803_dpdp_change_firm.down.sql" "$root/db/pending-migrations/0802_dpdp_client_never_billed.sql"; do
    if apply_file "$f" >/dev/null 2>&1; then echo "FAIL: $f ran with a later step applied"; exit 1; fi
  done
  echo "== 0805 down puts the earlier plan values back; up takes the settings again"
  psql_run -f "$root/db/pending-migrations/down/0805_dpdp_price_settings.down.sql"
  psql_run -c "do \$\$ begin if (select included_clients from dpdp.plan where key = 'firm') <> 10 then raise exception 'ASSERT FAILED: 0805 down left the included clients'; end if; end \$\$"
  apply_file "$root/db/pending-migrations/0805_dpdp_price_settings.sql"
  psql_run -c "do \$\$ begin if (select included_clients from dpdp.plan where key = 'firm') <> 20 then raise exception 'ASSERT FAILED: 0805 up after down'; end if; end \$\$"
fi
echo "== the whole journey, firm sign-up to dashboards (DPDP-083)"
psql_run -f "$here/journey.test.sql"
echo "PASS: all assertion files ($mode)"
