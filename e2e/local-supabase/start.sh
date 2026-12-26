#!/usr/bin/env bash
# Sobe um Supabase local descartável, com as migrations do repositório, para os
# testes E2E. Não usa Docker, projeto vinculado nem segredo externo.
#   bash e2e/local-supabase/start.sh         sobe e grava o status
#   bash e2e/local-supabase/start.sh stop    para e apaga
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
dir="${QF_E2E_SUPABASE_DIR:-${TMPDIR:-/tmp}/qf-e2e-supabase}"
export SUPABASE_EXPERIMENTAL_STACK=1 SUPABASE_HOME="$dir/home"
bin="$dir/cli/node_modules/.bin/supabase"

if [ "${1:-}" = stop ]; then
  if [ -x "$bin" ]; then (cd "$dir/work" && "$bin" stop > /dev/null 2>&1) || true; fi
  rm -rf "$dir/work" "$dir/status.json"
  exit 0
fi

mkdir -p "$dir/cli" "$dir/work"
if [ ! -x "$bin" ]; then
  echo '{"private":true,"allowScripts":{"supabase":true}}' > "$dir/cli/package.json"
  npm install --prefix "$dir/cli" --no-audit --no-fund supabase@3.5.0
fi

# O PostgreSQL não roda como root (contêineres); o CLI usa este usuário.
if [ "$(id -u)" = 0 ]; then
  id supabase-postgres > /dev/null 2>&1 || useradd --system --user-group supabase-postgres
  export SUPABASE_NATIVE_POSTGRES_USER=supabase-postgres
fi

# Cópia de trabalho: a configuração de teste nunca toca a pasta supabase/ do projeto.
rm -rf "$dir/work/supabase"
cp -r "$root/supabase" "$dir/work/supabase"
cat > "$dir/work/supabase/config.json" <<'JSON'
{
  "project_id": "qf-e2e",
  "auth": { "mfa": { "totp": { "enroll_enabled": true, "verify_enabled": true } } }
}
JSON

cd "$dir/work"
if ! "$bin" start --runtime native --preparation on-demand --output-format json > "$dir/status.json" 2> "$dir/start.log"; then
  rm -f "$dir/status.json"
  grep -iE 'error|failed|hint|migration' "$dir/start.log" | cut -c1-600 | tail -35 >&2 || true
  exit 1
fi
echo "Supabase local no ar: $dir/status.json"
