#!/usr/bin/env bash
# QF-BR01 — encrypted logical database backup; explicit execution only.
set -euo pipefail
umask 077
fail() { printf '%s\n' "$1" >&2; exit 1; }
if [[ "${1:-}" != "--execute" || $# != 1 ]]; then
  printf '%s\n' 'Usage: bash scripts/backup/backup.sh --execute' 'No database or cloud access without --execute.'
  exit 0
fi
for cmd in supabase gpg rclone tar sha256sum mktemp date flock; do
  command -v "$cmd" >/dev/null || fail "Missing required tool: $cmd"
done
[[ -n "${QF_BACKUP_DB_URL:-}" ]] || fail 'Missing database URL'
[[ "$QF_BACKUP_DB_URL" == postgresql://* || "$QF_BACKUP_DB_URL" == postgres://* ]] || fail 'Invalid database URL'
[[ "$QF_BACKUP_DB_URL" == *'sslmode=verify-full'* ]] || fail 'Require TLS verify-full and trusted CA'
[[ "${QF_BACKUP_RECIPIENT:-}" =~ ^([[:xdigit:]]{40}|[[:xdigit:]]{64})$ ]] || fail 'Use full GPG public key fingerprint'
[[ -n "${QF_BACKUP_WORKDIR:-}" && -d "$QF_BACKUP_WORKDIR" && -O "$QF_BACKUP_WORKDIR" ]] || fail 'Configure private encrypted working directory'
[[ "$(stat -c '%a' "$QF_BACKUP_WORKDIR")" == 700 ]] || fail 'Working directory must have mode 700'
remote='qf-backup:QuantumFinance/Backups'
exec 9>"$QF_BACKUP_WORKDIR/.backup.lock"
flock -n 9 || fail 'Another backup is running'
work=$(mktemp -d "$QF_BACKUP_WORKDIR/qf-backup.XXXXXXXX")
cleanup() { rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Tool output can contain database connection details. Keep it private and ephemeral.
gpg --batch --list-keys "$QF_BACKUP_RECIPIENT" >"$work/key.log" 2>&1 || fail 'Recovery public key unavailable'
supabase db dump --help >"$work/help.log" 2>&1 || fail 'Supabase CLI unavailable'
grep -q -- '--db-url' "$work/help.log" || fail 'Unsupported Supabase CLI; verify version before changing script'
mkdir "$work/payload"
dump() {
  supabase db dump --db-url "$QF_BACKUP_DB_URL" "$@" >"$work/dump.log" 2>&1 || fail 'Database dump failed; no upload'
}
dump -f "$work/payload/roles.sql" --role-only
dump -f "$work/payload/schema.sql"
dump -f "$work/payload/data.sql" --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes
dump -f "$work/payload/migration_history.sql" --schema supabase_migrations --data-only --use-copy
for name in roles schema data migration_history; do
  [[ -s "$work/payload/$name.sql" ]] || fail 'Empty dump; no upload'
done
(
  cd "$work/payload"
  printf 'format=qf-logical-v1\ncreated_utc=%s\n' "$(date -u +%FT%TZ)" >manifest.txt
  sha256sum roles.sql schema.sql data.sql migration_history.sql manifest.txt >SHA256SUMS
)
name="qf-$(date -u +%Y%m%dT%H%M%SZ)-$(basename "$work").tar.gz.gpg"
# Never write an unencrypted archive to cloud or Git. Recovery private key stays offline.
tar -C "$work/payload" -czf - roles.sql schema.sql data.sql migration_history.sql manifest.txt SHA256SUMS |
  gpg --batch --yes --trust-model always --recipient "$QF_BACKUP_RECIPIENT" --cipher-algo AES256 --encrypt --output "$work/$name" 2>"$work/encrypt.log" ||
  fail 'Encryption failed; no upload'
[[ -s "$work/$name" ]] || fail 'Empty encrypted archive'
local_hash=$(sha256sum "$work/$name" | cut -d ' ' -f 1)
rclone copyto --immutable "$work/$name" "$remote/$name" >"$work/upload.log" 2>&1 || fail 'Upload failed'
remote_hash=$(rclone cat "$remote/$name" 2>"$work/readback.log" | sha256sum | cut -d ' ' -f 1) || fail 'Remote readback failed'
[[ "$local_hash" == "$remote_hash" ]] || fail 'Remote SHA-256 mismatch; backup not verified'
printf '%s  %s\n' "$local_hash" "$name" >"$work/$name.sha256"
rclone copyto --immutable "$work/$name.sha256" "$remote/$name.sha256" >"$work/upload.log" 2>&1 || fail 'Verification marker upload failed'
marker=$(rclone cat "$remote/$name.sha256" 2>"$work/readback.log") || fail 'Verification marker readback failed'
[[ "$marker" == "$local_hash  $name" ]] || fail 'Verification marker mismatch'
printf 'BACKUP_TRANSFER_VERIFIED %s %s\n' "$name" "$local_hash"
# Retention stays manual until recovery drills and quota checks are proven.
