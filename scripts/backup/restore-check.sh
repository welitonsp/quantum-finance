#!/usr/bin/env bash
# QF-BR01 — restaura um dump lógico num Postgres/Supabase LOCAL descartável e confere
# que cada tabela do dump voltou com o mesmo número de linhas. Nunca aponte para produção.
#
# Uso: bash scripts/backup/restore-check.sh <pasta com os .sql> <postgresql://...@127.0.0.1:porta/postgres>
# Saída (sem dados pessoais): RESTORE_VERIFIED tables=<n> rows=<n>
set -euo pipefail
umask 077
fail() { printf 'RESTORE_FAILED %s\n' "$1" >&2; exit 1; }
[[ $# == 2 ]] || fail 'usage: restore-check.sh <payload dir> <local target url>'
payload=$(cd "$1" && pwd)
url=$2
[[ "$url" =~ ^postgres(ql)?://([^@/]+@)?(127\.0\.0\.1|localhost)[:/] ]] || fail 'target must be a local disposable database'
# libpq lets query parameters override the host in the URL: refuse them.
[[ ! "$url" =~ [?\&](host|hostaddr|service|servicefile)= ]] || fail 'host override not allowed in target URL'
image=${QF_BACKUP_PG_IMAGE:-supabase/postgres:17.12.0.006@sha256:1fe65f6411963e7aee04b9bbf4dbec784879cf179e447ca54b040454bb01e6a7}
for f in roles.sql schema.sql history_schema.sql data.sql migration_history.sql; do
  [[ -s "$payload/$f" ]] || fail "missing $f"
done
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
chmod 755 "$work"
psql_in_image() {
  docker run --rm -i --network host -v "$payload:/qf-payload:ro" -v "$work:/qf-work" \
    --entrypoint psql "$image" "$url" -X -q -v ON_ERROR_STOP=1 "$@"
}
# Same order as the official Supabase restore guide, in one transaction: all or nothing.
psql_in_image --single-transaction \
  -f /qf-payload/roles.sql -f /qf-payload/schema.sql -f /qf-payload/history_schema.sql \
  -c 'SET session_replication_role = replica' \
  -f /qf-payload/data.sql -f /qf-payload/migration_history.sql >/dev/null || fail 'psql restore error'
# Expected rows per table come from the dump itself (COPY text format: one line per row).
awk '/^COPY .* FROM stdin;$/ { table = $2; rows = 0; inside = 1; next }
     inside && /^\\\.$/ { print table "\t" rows; inside = 0; next }
     inside { rows++ }' "$payload/data.sql" "$payload/migration_history.sql" >"$work/expected.tsv"
[[ -s "$work/expected.tsv" ]] || fail 'dump has no COPY blocks'
{
  while IFS=$'\t' read -r table rows; do
    [[ "$table" =~ ^\"[a-z0-9_]+\"\.\"[a-z0-9_]+\"$ ]] || fail 'unexpected table identifier in dump'
    printf "SELECT '%s', count(*) FROM %s;\n" "${table//\"/}" "$table"
  done <"$work/expected.tsv"
} >"$work/count.sql"
psql_in_image -At -F $'\t' -f /qf-work/count.sql >"$work/actual.tsv" || fail 'count query error'
tables=0
total=0
while IFS=$'\t' read -r table rows; do
  actual=$(awk -F '\t' -v t="${table//\"/}" '$1 == t { print $2 }' "$work/actual.tsv")
  [[ "$actual" == "$rows" ]] || fail "row count mismatch in ${table//\"/}"
  tables=$((tables + 1))
  total=$((total + rows))
done <"$work/expected.tsv"
# A restore without row level security would expose every user's data: check it too.
want_policies=$(grep -cE '^CREATE POLICY .* ON "public"\.' "$payload/schema.sql" || true)
want_rls=$(grep -cE '^ALTER TABLE "public"\.".*" ENABLE ROW LEVEL SECURITY;$' "$payload/schema.sql" || true)
got=$(psql_in_image -At -c "SELECT (SELECT count(*) FROM pg_policies WHERE schemaname = 'public') || ' ' || (SELECT count(*) FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relrowsecurity)") ||
  fail 'catalog query error'
[[ "$got" == "$want_policies $want_rls" ]] || fail 'RLS policies differ from dump'
printf 'RESTORE_VERIFIED tables=%s rows=%s policies=%s rls_tables=%s\n' "$tables" "$total" "$want_policies" "$want_rls"
