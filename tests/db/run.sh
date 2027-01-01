#!/usr/bin/env bash
set -euo pipefail
# Always create a new local cluster. Never use a project/database URL.
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGUSER PGOPTIONS PGPASSWORD
export PATH="$(pg_config --bindir):$PATH"
cluster=$(mktemp -d /tmp/applyloop-test.XXXXXXXX)
export PGHOST="$cluster" PGDATABASE=postgres PGPORT=54388 PGOPTIONS='-c client_min_messages=warning'
initdb -A trust --locale=C -E UTF8 -D "$cluster/data" >/dev/null
cleanup() {
  pg_ctl -D "$cluster/data" -m fast stop >/dev/null
  node -e 'require("node:fs").rmSync(process.env.PGHOST, { recursive: true })'
}
pg_ctl -D "$cluster/data" -l "$cluster/server.log" -o "-h '' -p $PGPORT -k $cluster" start
trap cleanup EXIT
psql -Xq -v ON_ERROR_STOP=1 -f tests/db/bootstrap.sql
for file in supabase/migrations/*.sql; do
  psql -Xq -v ON_ERROR_STOP=1 -f "$file"
done
node scripts/schema.mjs "$@"
psql -X -v ON_ERROR_STOP=1 -f tests/db/workflows.sql
