#!/usr/bin/env bash
# FT01 · ENSAIO do caixa (cash_position: Contas e Hoje) com pagamentos de fatura.
# Só em PostgreSQL DESCARTÁVEL local; cria e apaga o próprio banco. Dados fictícios.
#   QF_ENSAIO_DESCARTAVEL=1 PGHOST=localhost PGUSER=postgres bash supabase/tests/ensaio_ft01_caixa_fatura.sh
# Os mesmos valores e datas estão em src/features/simulation/ft01CaixaFatura.test.ts,
# que prova o lado da fatura (Cartões/Gêmeo). Juntos: cada pagamento sai do caixa e
# abate a fatura no mesmo dia, uma vez.
set -euo pipefail
[[ "${QF_ENSAIO_DESCARTAVEL:-}" == 1 && "${PGHOST:-}" == localhost ]] || {
  echo 'Recusado: defina QF_ENSAIO_DESCARTAVEL=1 e use PGHOST=localhost (nunca o banco hospedado).' >&2; exit 1; }
cd "$(dirname "$0")/../.."
db="qf_ft01_$$"; scratch=$(mktemp -d)
cleanup() { dropdb --if-exists "$db" >/dev/null 2>&1 || true; rm -rf "$scratch"; }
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

uid='00000000-0000-0000-0000-00000000f701'
acc='00000000-0000-0000-0000-00000000f7a1'
card='00000000-0000-0000-0000-00000000f7c1'
login="set request.jwt.claim.sub to '$uid'; set request.jwt.claims to '{\"sub\":\"$uid\",\"aal\":\"aal2\"}'; set role authenticated;"
# Mesmo calendário do teste TS: cartão fecha dia 30 e vence dia 10; abertura da conta em 01/12/2026.
q <<SQL
insert into auth.users(id) values ('$uid');
insert into auth.mfa_factors(user_id,status) values ('$uid','verified');
insert into public.accounts(id,user_id,name,type,balance_cents,opening_date)
  values ('$acc','$uid','Conta fictícia','corrente',100000,'2026-12-01');
insert into public.credit_cards(id,user_id,name,limit_cents,closing_day,due_day)
  values ('$card','$uid','Cartão fictício',1000000,30,10);
insert into public.transactions(user_id,description,value_cents,type,category,date,account_id,card_id,paid_invoice_month,deleted_at) values
 ('$uid','Compra no cartão',20000,'saida','Outros','2026-12-15',null,'$card',null,null),
 ('$uid','Pagamento parcial',5000,'saida','Outros','2027-01-03','$acc','$card','2026-11',null),
 ('$uid','Pagamento agendado',3000,'saida','Outros','2027-01-08','$acc','$card','2026-11',null),
 ('$uid','Pagamento estornado',7000,'saida','Outros','2027-01-02','$acc','$card','2026-11',now());
SQL
bal() { q -c "$login select balance_cents from public.cash_position('$1'::date) where account_id='$acc'"; }
echo 'Caixa da conta (cash_position — Contas e Hoje):'
for pair in 2027-01-02:100000 2027-01-03:95000 2027-01-05:95000 2027-01-07:95000 2027-01-08:92000 2027-01-20:92000; do
  d=${pair%%:*}; want=${pair##*:}; got=$(bal "$d")
  printf '  %s  %7s\n' "$d" "$got"
  [[ "$got" == "$want" ]] || fail "em $d o caixa é $got, esperado $want"
done
unassigned=$(q -c "$login select balance_cents from public.cash_position('2027-01-20'::date) where account_id is null")
[[ "$unassigned" == 0 ]] || fail "compra no cartão afetou o caixa sem conta ($unassigned)"
echo 'OK: compra no cartão não sai do caixa; pagamento sai na própria data; agendado só no dia; estornado (excluído) nunca.'
echo 'FT01 caixa: PASS'
