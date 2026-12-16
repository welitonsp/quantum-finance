#!/usr/bin/env bash
# CX01 · ENSAIO de transferência futura entre contas A/B (dados fictícios).
# Só em PostgreSQL DESCARTÁVEL local; cria e apaga o próprio banco.
#   QF_ENSAIO_DESCARTAVEL=1 PGHOST=localhost PGUSER=postgres bash supabase/tests/ensaio_cx01_transferencias.sh
# Prova, com duas sessões reais: saldo antes/no dia/depois, soma constante, par íntegro,
# repetição idempotente (inclusive simultânea), falha após envio, exclusão por período,
# exclusão e restauração pelo dono. Registra (sem afirmar como correto) o que acontece
# com payload divergente sob a mesma chave.
set -euo pipefail
[[ "${QF_ENSAIO_DESCARTAVEL:-}" == 1 && "${PGHOST:-}" == localhost ]] || {
  echo 'Recusado: defina QF_ENSAIO_DESCARTAVEL=1 e use PGHOST=localhost (nunca o banco hospedado).' >&2; exit 1; }
cd "$(dirname "$0")/../.."
db="qf_cx01_$$"; scratch=$(mktemp -d); pids=()
cleanup() { for p in "${pids[@]:-}"; do [[ -n "$p" ]] && kill "$p" 2>/dev/null || true; done; dropdb --if-exists "$db" >/dev/null 2>&1 || true; rm -rf "$scratch"; }
trap cleanup EXIT
fail() { echo "FALHA: $*" >&2; exit 1; }
q() { psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$db" "$@"; }

createdb "$db"
sed -E '/^create role (anon|authenticated) nologin;$/d' supabase/tests/local_auth_stub.sql >"$scratch/stub.sql"
q -c "do \$\$ begin create role anon nologin; exception when duplicate_object then null; end \$\$;" \
  -c "do \$\$ begin create role authenticated nologin; exception when duplicate_object then null; end \$\$;" >/dev/null
q -f "$scratch/stub.sql" >/dev/null
for f in supabase/migrations/*.sql; do
  [[ "${f##*/}" == 20261203000037_transferencia_datada.sql ]] && { q -f supabase/tests/upgrade_transferencia_datada.sql >/dev/null 2>&1 || true; }
  q -f "$f" >/dev/null 2>&1 || fail "migration ${f##*/}"
done

uid='00000000-0000-0000-0000-00000000cc01'
acc_a='00000000-0000-0000-0000-00000000cca1'
acc_b='00000000-0000-0000-0000-00000000ccb1'
today=$(q -c "select (now() at time zone 'America/Sao_Paulo')::date")
day=$(q -c "select '$today'::date + 10")
key='cx01-chave-ficticia-0001'
login="set request.jwt.claim.sub to '$uid'; set request.jwt.claims to '{\"sub\":\"$uid\",\"aal\":\"aal2\",\"amr\":[{\"method\":\"password\",\"timestamp\":$(date +%s)}]}'; set role authenticated;"
q <<SQL
insert into auth.users(id) values ('$uid');
insert into auth.mfa_factors(user_id,status) values ('$uid','verified');
insert into public.accounts(id,user_id,name,type,balance_cents,opening_date) values
 ('$acc_a','$uid','Conta A fictícia','corrente',100000,'$today'::date - 30),
 ('$acc_b','$uid','Conta B fictícia','poupanca',0,'$today'::date - 30);
SQL
call() { echo "select public.create_transfer('$acc_a','$acc_b',${1:-10001},'${2:-$day}','Reserva fictícia','$key');"; }
bal() { q -c "$login select coalesce(string_agg(balance_cents::text, '/' order by account_id),'') from public.cash_position('$1'::date) where account_id is not null"; }
check() { # rótulo data A B
  local got; got=$(bal "$2"); [[ "$got" == "$3/$4" ]] || fail "$1: saldo A/B $got, esperado $3/$4"
  (( $3 + $4 == 100000 )) || fail "$1: soma $(( $3 + $4 ))"
  printf '  %-28s %s  A=%7s  B=%6s  soma=%s\n' "$1" "$2" "$3" "$4" $(( $3 + $4 ))
}

echo 'Saldos (centavos):'
check 'antes de transferir' "$today" 100000 0

# 1. duas sessões simultâneas com a mesma chave (a primeira segura a trava por 2s)
( q -c "begin; $login $(call); select pg_sleep(2); commit;" >"$scratch/s1" 2>&1 ) & pids+=($!)
sleep 0.5
( q -c "$login $(call)" >"$scratch/s2" 2>&1 ) & pids+=($!)
wait; pids=()
id1=$(grep -Eo '^[0-9a-f-]{36}$' "$scratch/s1" | head -1); id2=$(grep -Eo '^[0-9a-f-]{36}$' "$scratch/s2" | head -1)
[[ -n "$id1" && "$id1" == "$id2" ]] || fail "sessões simultâneas: $id1 / $id2 ($(cat "$scratch/s1" "$scratch/s2"))"
[[ $(q -c "select count(*) from public.transactions where user_id='$uid'") == 1 ]] || fail 'duplicou com duas sessões'
echo 'OK: duas sessões simultâneas com a mesma chave → um lançamento, mesmo id.'

# 2. falha após envio: resposta perdida → nova tentativa com a mesma chave
id3=$(q -c "$login $(call)" | grep -Eo '^[0-9a-f-]{36}$')
[[ "$id3" == "$id1" ]] || fail 'retentativa devolveu outro id'
# falha DENTRO da transação depois do INSERT: nada fica gravado; a nova tentativa grava uma vez
key_b='cx01-chave-ficticia-0002'
if q -c "begin; $login select public.create_transfer('$acc_a','$acc_b',5000,'$day','Falha fictícia','$key_b'); select 1/0; commit;" >/dev/null 2>&1; then fail 'falha injetada não falhou'; fi
[[ $(q -c "select count(*) from public.transactions where idempotency_key='$key_b'") == 0 ]] || fail 'falha deixou resíduo'
echo 'OK: resposta perdida → mesmo id; falha após o INSERT desfaz tudo.'

# 3. par íntegro e saldos antes/no dia/depois
[[ $(q -c "select count(*) from public.transactions where id='$id1' and type='transferencia' and from_account_id='$acc_a' and to_account_id='$acc_b' and value_cents=10001 and date='$day' and deleted_at is null") == 1 ]] || fail 'par da transferência'
check 'futura, hoje' "$today" 100000 0
check 'véspera' "$(q -c "select '$day'::date - 1")" 100000 0
check 'no dia' "$day" 89999 10001
check 'depois' "$(q -c "select '$day'::date + 15")" 89999 10001

# 4. payload divergente com a mesma chave (registro do comportamento atual)
div=$(q -c "$login select public.create_transfer('$acc_b','$acc_a',20002,'$today','Divergente fictícia','$key');" 2>&1 || true)
stored=$(q -c "select from_account_id||'>'||to_account_id||' '||value_cents||' '||date from public.transactions where id='$id1'")
if [[ "$div" == "$id1" ]]; then
  echo "ACHADO: mesma chave com contas/valor/data diferentes devolve o id original sem erro; gravado continua: ${stored//$acc_a/A}" | sed "s/$acc_b/B/"
else
  echo "OK: payload divergente recusado ($div)"
fi
[[ $(q -c "select count(*) from public.transactions where user_id='$uid'") == 1 ]] || fail 'divergente criou lançamento'

# 5. exclusão e restauração pelo dono (soft delete)
q -c "$login update public.transactions set deleted_at=now() where id='$id1';" >/dev/null
check 'excluída pelo dono, no dia' "$day" 100000 0
q -c "$login update public.transactions set deleted_at=null where id='$id1';" >/dev/null
check 'restaurada, no dia' "$day" 89999 10001
[[ $(q -c "select from_account_id='$acc_a' and to_account_id='$acc_b' from public.transactions where id='$id1'") == t ]] || fail 'restauração quebrou o par'
echo 'OK: exclusão e restauração pelo dono mantêm o par e a soma.'

# 6. exclusão por período que cobre a data da transferência
n=$(q -c "$login select public.delete_my_transactions('$day','$day');" | tail -1)
[[ "$n" == 1 ]] || fail "exclusão por período removeu $n"
check 'após exclusão por período' "$day" 100000 0
[[ $(q -c "select count(*) from public.transactions where user_id='$uid'") == 0 ]] || fail 'sobrou metade do par'
echo 'OK: exclusão por período remove o par inteiro (uma linha), soma constante.'
echo 'CX01 ensaio local: PASS'
