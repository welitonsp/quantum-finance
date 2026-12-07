#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ "${CI:-}" == true && "${PGHOST:-}" == localhost && -z "${PGHOSTADDR:-}" && -z "${PGSERVICE:-}" &&
   "${QF_POSTGRES_CONTAINER:-}" =~ ^[a-f0-9]{64}$ ]] || {
  echo 'Este ensaio requer o PostgreSQL descartável do CI em localhost.' >&2
  exit 1
}

base="qf_backup_source_$$"
restored="qf_backup_restore_$$"
scratch=$(mktemp -d)
archive="$scratch/transferencia.dump"
test_files="$(dirname "${BASH_SOURCE[0]}")"

createdb --maintenance-db=postgres --template=postgres "$base"
psql -X -v ON_ERROR_STOP=1 --single-transaction --dbname="$base" -f "$test_files/transferencia_legada_fixture.sql" >/dev/null

fingerprint() {
  psql -X -v ON_ERROR_STOP=1 -At --dbname="$1" <<'SQL'
select md5(concat_ws('|',
  (select jsonb_agg(to_jsonb(u) order by id) from auth.users u),
  (select jsonb_agg(to_jsonb(a) order by id) from public.accounts a),
  (select jsonb_agg(to_jsonb(t) order by id) from public.transactions t),
  (select jsonb_agg(to_jsonb(h) order by id) from public.transaction_history h),
  (select jsonb_agg(to_jsonb(h) order by id) from public.account_history h),
  (select jsonb_agg(to_jsonb(p) order by tablename, policyname)
     from pg_policies p where schemaname = 'public' and tablename in ('accounts', 'transactions')),
  pg_get_functiondef('public.cash_position(date)'::regprocedure)));
SQL
}

before=$(fingerprint "$base")
# Use os clientes da imagem do serviço para que a versão seja a mesma do servidor.
docker exec -i "$QF_POSTGRES_CONTAINER" pg_dump -U postgres --format=custom --dbname="$base" > "$archive"
test -s "$archive"
createdb --maintenance-db=postgres --template=template0 "$restored"
docker exec -i "$QF_POSTGRES_CONTAINER" pg_restore -U postgres --exit-on-error --single-transaction --dbname="$restored" < "$archive"
after=$(fingerprint "$restored")
[[ "$before" =~ ^[a-f0-9]{32}$ && "$before" == "$after" ]]

psql -X -v ON_ERROR_STOP=1 --dbname="$restored" <<'SQL'
begin;
do $$
begin
  if (select count(*) from public.accounts) <> 3
     or (select count(*) from public.transactions) <> 3
     or (select count(*) from public.transaction_history) < 3
     or not has_function_privilege('authenticated', 'public.cash_position(date)', 'EXECUTE')
     or has_function_privilege('anon', 'public.cash_position(date)', 'EXECUTE') then
    raise exception 'Contas, histórico ou permissões restaurados incorretamente';
  end if;
end $$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000b37';
set local request.jwt.claims = '{"aal":"aal2"}';
do $$
begin
  if (select balance_cents from public.cash_position('2026-02-28')
      where account_id = '00000000-0000-0000-0000-000000001b37') is distinct from 9300
     or (select balance_cents from public.cash_position('2026-02-28')
      where account_id = '00000000-0000-0000-0000-000000002b37') is distinct from 1700 then
    raise exception 'Os saldos legados devem permanecer iguais após a restauração lógica';
  end if;
end $$;
rollback;
SQL

echo 'backup_transferencia_logico: OK'
