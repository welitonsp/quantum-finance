#!/usr/bin/env bash
# Synthetic end-to-end test of encryption and upload; never contacts DB or cloud.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
mkdir -m 700 "$tmp/bin" "$tmp/gnupg" "$tmp/work" "$tmp/remote" "$tmp/restore"
unset QF_BACKUP_VERIFY_DB_URL QF_BACKUP_DEST QF_BACKUP_CA_FILE QF_BACKUP_PG_IMAGE QF_BACKUP_PASSPHRASE_FILE QF_BACKUP_RETENTION_DAYS
export GNUPGHOME="$tmp/gnupg" FAKE_REMOTE="$tmp/remote"
gpg --batch --passphrase '' --quick-generate-key 'QF Synthetic Test <fixture@example.invalid>' rsa2048 encr 1d >/dev/null 2>&1
export QF_BACKUP_RECIPIENT=$(gpg --batch --with-colons --list-keys | awk -F: '$1=="fpr" {print $10;exit}')
export QF_BACKUP_DB_URL='postgresql://fixture.invalid/postgres?sslmode=verify-full'
export QF_BACKUP_WORKDIR="$tmp/work"
cat >"$tmp/bin/supabase" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$*" == *--help* ]]; then echo '--dry-run --remote[=<ref|branch|url>]'; exit; fi
[[ "$*" == *--dry-run* ]] || exit 1
[[ "${FAKE_DUMP_FAIL:-0}" == 0 ]] || exit 9
printf '%s\n' 'Target: fixture' '#!/usr/bin/env bash' 'set -euo pipefail' 'pg_dump --fixture'
STUB
cat >"$tmp/bin/docker" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == run ]]
[[ " $* " == *" PGSSLMODE=verify-full "* ]] || { echo 'TLS verify-full not enforced' >&2; exit 7; }
grep -q '^pg_dump --fixture$' -
printf '%s\n' 'SELECT 42; -- SYNTHETIC_FIXTURE' 'COPY "public"."fixture" ("id") FROM stdin;' '1' '\.'
STUB
cat >"$tmp/bin/rclone" <<'STUB'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  copyto) [[ "$2" == --immutable ]]; cp "$3" "$FAKE_REMOTE/$(basename "$4")";;
  cat) if [[ "${FAKE_CORRUPT:-0}" == 1 && "$2" == *.gpg ]]; then printf corrupted; else cat "$FAKE_REMOTE/$(basename "$2")"; fi;;
  delete) printf '%s\n' "$*" >"$FAKE_REMOTE/.delete-args";;
  *) exit 1;;
esac
STUB
chmod 700 "$tmp/bin/"*
export PATH="$tmp/bin:$PATH"
bash "$root/scripts/backup/backup.sh"
[[ -z "$(ls -A "$FAKE_REMOTE")" ]]
bash "$root/scripts/backup/backup.sh" --execute
shopt -s nullglob
archives=("$FAKE_REMOTE/"*.gpg)
markers=("$FAKE_REMOTE/"*.sha256)
[[ ${#archives[@]} == 1 && ${#markers[@]} == 1 ]]
(cd "$FAKE_REMOTE"; sha256sum -c "$(basename "${markers[0]}")")
if grep -aq 'SYNTHETIC_FIXTURE' "${archives[0]}"; then echo 'Plaintext leaked'; exit 1; fi
gpg --batch --decrypt "${archives[0]}" 2>/dev/null | tar -xzf - -C "$tmp/restore"
(cd "$tmp/restore"; sha256sum -c SHA256SUMS; grep -q SYNTHETIC_FIXTURE data.sql)
if FAKE_DUMP_FAIL=1 bash "$root/scripts/backup/backup.sh" --execute; then echo 'Failed dump accepted'; exit 1; fi
archives=("$FAKE_REMOTE/"*.gpg)
[[ ${#archives[@]} == 1 ]]
if FAKE_CORRUPT=1 bash "$root/scripts/backup/backup.sh" --execute; then echo 'Corrupted remote accepted'; exit 1; fi
markers=("$FAKE_REMOTE/"*.sha256)
[[ ${#markers[@]} == 1 ]]
[[ -z "$(find "$tmp/work" -mindepth 1 -maxdepth 1 -type d -print)" ]]
# Local destination (GitHub Actions artifact mode).
mkdir -m 700 "$tmp/out"
QF_BACKUP_DEST="dir:$tmp/out" bash "$root/scripts/backup/backup.sh" --execute
(cd "$tmp/out"; sha256sum -c ./*.sha256)
if QF_BACKUP_DEST=dir:relative bash "$root/scripts/backup/backup.sh" --execute; then echo 'Relative destination accepted'; exit 1; fi
if QF_BACKUP_VERIFY_DB_URL='postgresql://u:p@db.example.invalid:5432/postgres' bash "$root/scripts/backup/backup.sh" --execute; then echo 'Remote restore target accepted'; exit 1; fi
if QF_BACKUP_CA_FILE="$tmp/missing.pem" bash "$root/scripts/backup/backup.sh" --execute; then echo 'Missing CA accepted'; exit 1; fi
if QF_BACKUP_VERIFY_DB_URL='postgresql://u:p@127.0.0.1/postgres?host=db.example.invalid' bash "$root/scripts/backup/backup.sh" --execute; then echo 'Host override in restore target accepted'; exit 1; fi
if QF_BACKUP_DB_URL='postgresql://u:p@127.0.0.1/postgres?hostaddr=192.0.2.1' bash "$root/scripts/backup/backup.sh" --execute; then echo 'Host override in source accepted'; exit 1; fi
if bash "$root/scripts/backup/restore-check.sh" "$tmp/restore" 'postgresql://u:p@localhost:5432/postgres?service=prod'; then echo 'Host override accepted by restore check'; exit 1; fi
# Relative working directory is resolved before the script changes directory.
# Passphrase mode (no GPG key pair) with retention on the rclone destination.
printf '%s\n' 'correct horse battery staple fixture' >"$tmp/pass"
chmod 600 "$tmp/pass"
rm -f "$FAKE_REMOTE"/*
QF_BACKUP_RECIPIENT='' QF_BACKUP_PASSPHRASE_FILE="$tmp/pass" QF_BACKUP_RETENTION_DAYS=30 bash "$root/scripts/backup/backup.sh" --execute
grep -q -- '--min-age 30d' "$FAKE_REMOTE/.delete-args"
archives=("$FAKE_REMOTE/"*.gpg)
[[ ${#archives[@]} == 1 ]]
if grep -aq 'SYNTHETIC_FIXTURE' "${archives[0]}"; then echo 'Plaintext leaked (passphrase)'; exit 1; fi
mkdir -m 700 "$tmp/restore-pass"
gpg --batch --pinentry-mode loopback --passphrase-file "$tmp/pass" --decrypt "${archives[0]}" 2>/dev/null | tar -xzf - -C "$tmp/restore-pass"
(cd "$tmp/restore-pass"; sha256sum -c SHA256SUMS >/dev/null)
printf '%s\n' 'wrong passphrase for fixture!!' >"$tmp/wrong"
if gpg --batch --pinentry-mode loopback --passphrase-file "$tmp/wrong" --decrypt "${archives[0]}" >/dev/null 2>&1; then echo 'Wrong passphrase accepted'; exit 1; fi
printf '%s\n' 'short' >"$tmp/short"; chmod 600 "$tmp/short"
if QF_BACKUP_RECIPIENT='' QF_BACKUP_PASSPHRASE_FILE="$tmp/short" bash "$root/scripts/backup/backup.sh" --execute; then echo 'Short passphrase accepted'; exit 1; fi
if QF_BACKUP_PASSPHRASE_FILE="$tmp/pass" bash "$root/scripts/backup/backup.sh" --execute; then echo 'Recipient and passphrase together accepted'; exit 1; fi
if QF_BACKUP_DEST="dir:$tmp/out" QF_BACKUP_RETENTION_DAYS=30 bash "$root/scripts/backup/backup.sh" --execute; then echo 'Retention outside rclone accepted'; exit 1; fi
(cd "$tmp" && QF_BACKUP_WORKDIR=work QF_BACKUP_DEST="dir:$tmp/out" bash "$root/scripts/backup/backup.sh" --execute)
[[ -z "$(find "$tmp/work" -mindepth 1 -maxdepth 1 -type d -print)" ]]
echo 'PASS: dry-run, TLS, encryption/decryption, checksums, dump failure, remote corruption, local destination, host overrides, relative workdir, passphrase, retention, guards, cleanup.'
