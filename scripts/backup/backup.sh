#!/usr/bin/env bash
# QF-BR01 — backup lógico criptografado do Supabase; só roda com --execute.
#
# Variáveis:
#   QF_BACKUP_DB_URL         origem (postgresql://...). Fora de 127.0.0.1/localhost a conexão
#                            usa TLS verify-full com a CA do Supabase (QF_BACKUP_CA_FILE).
#   QF_BACKUP_RECIPIENT      impressão digital completa da chave pública GPG de recuperação, OU
#   QF_BACKUP_PASSPHRASE_FILE arquivo privado com a senha de recuperação (cifra simétrica AES-256).
#   QF_BACKUP_RETENTION_DAYS opcional, só com rclone: apaga do destino as cópias qf-* mais antigas.
#   QF_BACKUP_WORKDIR        diretório privado (modo 700) para arquivos temporários.
#   QF_BACKUP_DEST           rclone (padrão: qf-backup:QuantumFinance/Backups) ou dir:<caminho absoluto>.
#   QF_BACKUP_VERIFY_DB_URL  opcional: Postgres local DESCARTÁVEL onde o dump é restaurado e
#                            conferido antes de cifrar. Sem restauração conferida, nada é enviado.
set -euo pipefail
umask 077
fail() { printf '%s\n' "$1" >&2; exit 1; }
if [[ "${1:-}" != "--execute" || $# != 1 ]]; then
  printf '%s\n' 'Usage: bash scripts/backup/backup.sh --execute' 'No database or cloud access without --execute.'
  exit 0
fi
here=$(cd "$(dirname "$0")" && pwd)
dest=${QF_BACKUP_DEST:-rclone}
image=${QF_BACKUP_PG_IMAGE:-supabase/postgres:17.12.0.006@sha256:1fe65f6411963e7aee04b9bbf4dbec784879cf179e447ca54b040454bb01e6a7}
need=(supabase docker gpg tar sha256sum mktemp date flock)
[[ "$dest" == rclone ]] && need+=(rclone)
for cmd in "${need[@]}"; do
  command -v "$cmd" >/dev/null || fail "Missing required tool: $cmd"
done
# libpq lets query parameters (host, hostaddr, service) override the host in the URL.
url_host() {
  [[ "$1" =~ [?\&](host|hostaddr|service|servicefile)= ]] && return 1
  [[ "$1" =~ ^postgres(ql)?://([^@/]+@)?([^:/?]+) ]] && printf '%s' "${BASH_REMATCH[3]}"
}
is_local() { [[ "$1" == 127.0.0.1 || "$1" == localhost ]]; }
[[ -n "${QF_BACKUP_DB_URL:-}" ]] || fail 'Missing database URL'
src_host=$(url_host "$QF_BACKUP_DB_URL") || fail 'Invalid database URL'
ca_file=${QF_BACKUP_CA_FILE:-$here/supabase-root-ca.pem}
if is_local "$src_host"; then
  sslmode=disable
else
  sslmode=verify-full
  [[ -s "$ca_file" ]] || fail 'Missing Supabase root CA file'
fi
if [[ -n "${QF_BACKUP_VERIFY_DB_URL:-}" ]]; then
  verify_host=$(url_host "$QF_BACKUP_VERIFY_DB_URL") || fail 'Invalid verification database URL'
  is_local "$verify_host" || fail 'Restore check only runs against a local disposable database'
  [[ "$QF_BACKUP_VERIFY_DB_URL" != "$QF_BACKUP_DB_URL" ]] || fail 'Restore target must differ from source'
fi
case "$dest" in
  rclone) remote='qf-backup:QuantumFinance/Backups' ;;
  dir:/*) out_dir=${dest#dir:}; [[ -d "$out_dir" && -O "$out_dir" ]] || fail 'Destination directory missing' ;;
  *) fail 'QF_BACKUP_DEST must be rclone or dir:<absolute path>' ;;
esac
if [[ -n "${QF_BACKUP_PASSPHRASE_FILE:-}" ]]; then
  [[ -z "${QF_BACKUP_RECIPIENT:-}" ]] || fail 'Use either a GPG recipient or a passphrase, not both'
  [[ -f "$QF_BACKUP_PASSPHRASE_FILE" && -O "$QF_BACKUP_PASSPHRASE_FILE" ]] || fail 'Passphrase file missing'
  [[ "$(stat -c '%a' "$QF_BACKUP_PASSPHRASE_FILE")" == 600 ]] || fail 'Passphrase file must have mode 600'
  (( $(head -n 1 "$QF_BACKUP_PASSPHRASE_FILE" | tr -d '\r\n' | wc -c) >= 20 )) || fail 'Passphrase must have at least 20 characters'
  QF_BACKUP_PASSPHRASE_FILE=$(cd "$(dirname "$QF_BACKUP_PASSPHRASE_FILE")" && pwd -P)/$(basename "$QF_BACKUP_PASSPHRASE_FILE")
else
  [[ "${QF_BACKUP_RECIPIENT:-}" =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ]] || fail 'Use full GPG public key fingerprint'
fi
retention=${QF_BACKUP_RETENTION_DAYS:-}
[[ -z "$retention" || ( "$retention" =~ ^[0-9]+$ && "$retention" -ge 7 && "$dest" == rclone ) ]] || fail 'Retention needs rclone and at least 7 days'
[[ -n "${QF_BACKUP_WORKDIR:-}" && -d "$QF_BACKUP_WORKDIR" && -O "$QF_BACKUP_WORKDIR" ]] || fail 'Configure private encrypted working directory'
[[ "$(stat -c '%a' "$QF_BACKUP_WORKDIR")" == 700 ]] || fail 'Working directory must have mode 700'
QF_BACKUP_WORKDIR=$(cd "$QF_BACKUP_WORKDIR" && pwd -P)
exec 9>"$QF_BACKUP_WORKDIR/.backup.lock"
flock -n 9 || fail 'Another backup is running'
work=$(mktemp -d "$QF_BACKUP_WORKDIR/qf-backup.XXXXXXXX")
cleanup() { rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cd "$work" # the CLI writes supabase/.temp under the current directory
# Tool output can contain database connection details. Keep it private and ephemeral.
if [[ -n "${QF_BACKUP_PASSPHRASE_FILE:-}" ]]; then
  cipher=(--symmetric --pinentry-mode loopback --passphrase-file "$QF_BACKUP_PASSPHRASE_FILE"
    --s2k-mode 3 --s2k-digest-algo SHA512 --s2k-count 65011712)
else
  gpg --batch --list-keys "$QF_BACKUP_RECIPIENT" >"$work/key.log" 2>&1 || fail 'Recovery public key unavailable'
  cipher=(--trust-model always --recipient "$QF_BACKUP_RECIPIENT" --encrypt)
fi
supabase db dump --help >"$work/help.log" 2>&1 || fail 'Supabase CLI unavailable'
grep -q -- '--dry-run' "$work/help.log" || fail 'Unsupported Supabase CLI; verify version before changing script'
if grep -q -- '--remote\[' "$work/help.log"; then target=(--remote="$QF_BACKUP_DB_URL"); else target=(--db-url "$QF_BACKUP_DB_URL"); fi
mkdir -m 755 "$work/tls"
if [[ "$sslmode" == verify-full ]]; then cp "$ca_file" "$work/tls/ca.pem"; chmod 644 "$work/tls/ca.pem"; fi
mkdir "$work/payload"
# The CLI only prints its pg_dump plan here (no connection). The plan runs in the pinned
# Postgres image with TLS verify-full, which the CLI itself does not enforce for URLs.
dump() {
  local file=$1; shift
  supabase db dump --dry-run "${target[@]}" "$@" >"$work/plan.out" 2>"$work/dump.log" || fail 'Dump plan failed; no upload'
  sed -n '/^#!\/usr\/bin\/env bash$/,$p' "$work/plan.out" >"$work/plan.sh"
  grep -qE '^pg_dump(all)? ' "$work/plan.sh" || fail 'Unexpected dump plan; no upload'
  docker run --rm -i --network host -v "$work/tls:/qf-tls:ro" \
    -e PGSSLMODE="$sslmode" -e PGSSLROOTCERT=/qf-tls/ca.pem -e PGCONNECT_TIMEOUT=20 \
    --entrypoint bash "$image" -s <"$work/plan.sh" >"$work/payload/$file" 2>>"$work/dump.log" ||
    fail 'Database dump failed; no upload'
  rm -f "$work/plan.out" "$work/plan.sh"
}
dump roles.sql --role-only
dump schema.sql
dump data.sql --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes
dump history_schema.sql --schema supabase_migrations
dump migration_history.sql --schema supabase_migrations --data-only --use-copy
files=(roles.sql schema.sql history_schema.sql data.sql migration_history.sql)
for name in "${files[@]}"; do
  [[ -s "$work/payload/$name" ]] || fail 'Empty dump; no upload'
done
grep -q '^COPY ' "$work/payload/data.sql" || fail 'Data dump has no tables; no upload'
if [[ -n "${QF_BACKUP_VERIFY_DB_URL:-}" ]]; then
  QF_BACKUP_PG_IMAGE="$image" bash "$here/restore-check.sh" "$work/payload" "$QF_BACKUP_VERIFY_DB_URL" >"$work/payload/restore-check.txt" 2>"$work/restore.log" ||
    { grep -E '^RESTORE_' "$work/restore.log" >&2 || true; fail 'Restore check failed; no upload'; }
  files+=(restore-check.txt)
  cat "$work/payload/restore-check.txt"
fi
(
  cd "$work/payload"
  printf 'format=qf-logical-v2\ncreated_utc=%s\n' "$(date -u +%FT%TZ)" >manifest.txt
  sha256sum "${files[@]}" manifest.txt >SHA256SUMS
)
name="qf-$(date -u +%Y%m%dT%H%M%SZ)-$(basename "$work").tar.gz.gpg"
# Never write an unencrypted archive to cloud or Git. Recovery private key stays offline.
tar -C "$work/payload" -czf - "${files[@]}" manifest.txt SHA256SUMS |
  gpg --batch --yes "${cipher[@]}" --cipher-algo AES256 --output "$work/$name" 2>"$work/encrypt.log" ||
  fail 'Encryption failed; no upload'
[[ -s "$work/$name" ]] || fail 'Empty encrypted archive'
rm -rf -- "$work/payload"
local_hash=$(sha256sum "$work/$name" | cut -d ' ' -f 1)
printf '%s  %s\n' "$local_hash" "$name" >"$work/$name.sha256"
if [[ "$dest" == rclone ]]; then
  rclone copyto --immutable "$work/$name" "$remote/$name" >"$work/upload.log" 2>&1 || fail 'Upload failed'
  remote_hash=$(rclone cat "$remote/$name" 2>"$work/readback.log" | sha256sum | cut -d ' ' -f 1) || fail 'Remote readback failed'
  [[ "$local_hash" == "$remote_hash" ]] || fail 'Remote SHA-256 mismatch; backup not verified'
  rclone copyto --immutable "$work/$name.sha256" "$remote/$name.sha256" >"$work/upload.log" 2>&1 || fail 'Verification marker upload failed'
  marker=$(rclone cat "$remote/$name.sha256" 2>"$work/readback.log") || fail 'Verification marker readback failed'
else
  [[ ! -e "$out_dir/$name" ]] || fail 'Destination file already exists'
  cp "$work/$name" "$work/$name.sha256" "$out_dir/"
  remote_hash=$(sha256sum "$out_dir/$name" | cut -d ' ' -f 1)
  [[ "$local_hash" == "$remote_hash" ]] || fail 'Destination SHA-256 mismatch; backup not verified'
  marker=$(cat "$out_dir/$name.sha256")
fi
[[ "$marker" == "$local_hash  $name" ]] || fail 'Verification marker mismatch'
printf 'BACKUP_TRANSFER_VERIFIED %s %s\n' "$name" "$local_hash"
# Retention: only after today's copy is verified, only this job's files, never the newest ones.
if [[ -n "$retention" ]]; then
  rclone delete "$remote" --min-age "${retention}d" --include 'qf-*.tar.gz.gpg' --include 'qf-*.tar.gz.gpg.sha256' \
    >"$work/retention.log" 2>&1 || fail 'Retention cleanup failed (backup itself is verified)'
fi
