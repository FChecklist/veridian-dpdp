#!/usr/bin/env bash
# Builds a throwaway Postgres database the way the live project was built:
# the reference DPDP migrations in filename order, then 0764. Then it runs
# the 0764 assertions.
#
#   DPDP_TEST_DATABASE_URL=postgres://... db/tests/run-chain.sh         (lean run)
#   DPDP_TEST_DATABASE_URL=postgres://... db/tests/run-chain.sh full    (adds rollback and re-apply checks)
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

echo "== bootstrap (test stand-in for Supabase)"
psql_run -f "$here/bootstrap.sql"

echo "== reference chain, in filename order"
count=0
while IFS= read -r f; do
  apply_file "$f"
  count=$((count + 1))
done < <(find "$root/db/reference-migrations-from-compliance-tracker" -maxdepth 1 -name '*.sql' | LC_ALL=C sort)
echo "applied $count reference files"

up="$root/db/pending-migrations/0764_dpdp_invite_pending_approval.sql"
down="$root/db/pending-migrations/down/0764_dpdp_invite_pending_approval.down.sql"

echo "== 0764 up"
apply_file "$up"

if [ "$mode" = "full" ]; then
  echo "== 0764 down (rollback round trip)"
  psql_run -f "$down"
  psql_run -f "$here/0764_rollback_checks.sql"
  echo "== 0764 up again (idempotency: applied twice)"
  apply_file "$up"
  apply_file "$up"
fi

echo "== 0764 assertions"
psql_run -f "$here/0764_invite_pending_approval.test.sql"
echo "PASS: 0764 assertions ($mode)"
