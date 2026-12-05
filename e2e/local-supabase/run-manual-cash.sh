#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${SUPABASE_BIN:=supabase}"

# Toda escrita de teste é restrita pelo script Node ao endpoint Supabase local.
if [ -n "${QF_SUPABASE_STATUS_FILE:-}" ]; then
  QF_LOCAL_SUPABASE="$(node -e '
    const fs = require("node:fs");
    const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    if (data.runtime !== "native" || !data.env) process.exit(1);
    process.stdout.write(JSON.stringify(data.env));
  ' "$QF_SUPABASE_STATUS_FILE")"
else
  QF_LOCAL_SUPABASE="$("$SUPABASE_BIN" status --output json)"
fi
VITE_SUPABASE_URL="$(node -e '
  const {API_URL} = JSON.parse(process.argv[1]);
  if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(API_URL ?? "")) process.exit(1);
  process.stdout.write(API_URL);
' "$QF_LOCAL_SUPABASE")"
VITE_SUPABASE_ANON_KEY="$(node -e '
  const {ANON_KEY} = JSON.parse(process.argv[1]);
  if (!ANON_KEY) process.exit(1);
  process.stdout.write(ANON_KEY);
' "$QF_LOCAL_SUPABASE")"
export VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY VITE_AUTH_PROVIDER=supabase VITE_TEST_MANUAL_CASH=true
# A primeira chamada ativa Auth no runtime nativo.
curl -fsS --noproxy '*' --retry 10 --retry-all-errors --retry-max-time 180 --max-time 20 \
  -H "apikey: $VITE_SUPABASE_ANON_KEY" "$VITE_SUPABASE_URL/auth/v1/health" >/dev/null
node_modules/.bin/vite --host 127.0.0.1 --port 4186 --strictPort > "${RUNNER_TEMP:-/tmp}/qf-manual-cash-vite.log" 2>&1 &
vite_pid=$!
trap 'kill "$vite_pid" 2>/dev/null || true' EXIT
ready=false
for _ in {1..30}; do
  if curl -fsS --noproxy '*' http://127.0.0.1:4186/e2e/local-supabase/manual-cash.html >/dev/null 2>&1; then
    ready=true
    break
  fi
  kill -0 "$vite_pid" 2>/dev/null || break
  sleep 1
done
if [ "$ready" != true ]; then
  tail -40 "${RUNNER_TEMP:-/tmp}/qf-manual-cash-vite.log"
  exit 1
fi
QF_LOCAL_SUPABASE="$QF_LOCAL_SUPABASE" node e2e/local-supabase/manual-cash.mjs
