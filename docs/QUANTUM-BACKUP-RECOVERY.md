# QF-BR01 — Quantum Backup & Recovery
Status: draft; not active. No production data accessed by the test workflow.
## Scope
Logical database backup based on the Supabase CLI (roles, schema, data and migration history), encrypted with the owner's GPG public key (AES-256 session cipher). Only ciphertext and SHA-256 marker are sent to a dedicated private Google Drive folder via rclone. OneDrive can replace the remote without changing the runner. No SQL, tokens, private keys, or dumps in Git, Vercel, artifacts, or logs.
This is not a full platform snapshot: Storage object bytes, Edge Function secrets, external services, Auth/provider settings, Realtime publications, custom managed-schema objects and Vault encryption keys need separate inventory/recovery steps. The separate CLI dumps are not one atomic cross-file snapshot; coordinate schema changes with the backup window. No PITR claim.
## Owner setup (local Linux/WSL, initially manual)
1. Use a dedicated trusted workstation, encrypted disk, private working directory (chmod 700), and install audited versions of Supabase CLI, Docker if required, GnuPG and rclone. Verify the version and flags against official documentation.
2. In Supabase Connect, obtain the session-pooler connection string (port 5432) and configure trusted CA + sslmode=verify-full. Use a dedicated minimally privileged backup role only if completeness is demonstrated; otherwise protect the necessary database credential in the OS credential store. Never place credentials in chat, files tracked by Git, or frontend variables. Do not run concurrently with schema changes.
3. Generate a recovery encryption key offline; store the private key and passphrase in separate secure locations. Import ONLY the public key to the backup workstation and independently verify the full fingerprint. Configure QF_BACKUP_RECIPIENT, QF_BACKUP_DB_URL and QF_BACKUP_WORKDIR in the trusted execution environment.
4. Run rclone config, create remote qf-backup pointing to your PERSONAL Google Drive via OAuth, confirm the account and private destination QuantumFinance/Backups. Keep rclone config private (permissions 600) and use the smallest working OAuth scope. Do not share the folder. For OneDrive use a separate validated configuration.
5. Run bash scripts/backup/test-backup.sh first; then bash scripts/backup/backup.sh --execute. No automatic schedule yet. A successful transfer prints BACKUP_TRANSFER_VERIFIED only after remote readback and marker verification. This does NOT prove restorability.
6. Download a verified encrypted pair to a private recovery workstation, check sha256sum -c <archive>.sha256, decrypt using GPG, inspect tar entries before extracting in an empty private directory, then verify SHA256SUMS. Restore using the official CLI guide into an isolated disposable environment only; never target production. Validate catalog signature, RLS/MFA, account deletion guards, migration history, totals and representative synthetic workflows. Record RPO/RTO and drill results without personal data.
7. After first successful recovery drill, enable local daily scheduling (e.g. Task Scheduler launches a trusted WSL wrapper that retrieves secrets at runtime; or cron on an always-on Linux host). Use one run daily, lock against overlap, timeout/alert on missing success, and no paid runner. PC offline means missed backup. Monitor freshness, quota and recovery test status; no claim of continuous coverage.
8. Retain the latest 30 successful verified daily snapshots subject to quota. Initially review manually: do not delete any verified backup until restore is demonstrated. Automated retention must only select files owned by this dedicated job, preserve last known recoverable copies, and be tested with synthetic fixtures first.
## Acceptance / remaining work
- Synthetic encryption round-trip and corrupt upload rejection; CI without secrets.
- First real encrypted Drive upload only after owner configures destination and credentials; check quota.
- Actual disposable Supabase restore drill and managed-schema/platform inventory.
- Daily scheduler and missed-run alert; retention automation; owner-only UI status metadata (never SQL or credentials). These are follow-up stages, not delivered by this PR.
## Sources
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/docs/guides/deployment/ci/backups
- https://rclone.org/drive/
