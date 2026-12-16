#!/usr/bin/env bash
# RC01 · ENSAIO de upgrade da migration 91 a partir do estado anterior.
# Só em PostgreSQL DESCARTÁVEL local (cria e apaga os próprios bancos). Dados fictícios.
#   QF_ENSAIO_DESCARTAVEL=1 PGHOST=localhost PGUSER=postgres bash supabase/tests/ensaio_rc01_upgrade_recorrencias.sh
# Cobre o que o recurring_trace_concurrency_backup.sh (CI, banco novo) não cobre:
#   1. execuções legadas gravadas ANTES da 91 continuam sem duplicata depois dela;
#   2. retentativa após timeout de cliente não cria segundo lançamento;
#   3. exportação/restauração lógica depois do upgrade preserva dados e vínculos.
set -euo pipefail
[[ "${QF_ENSAIO_DESCARTAVEL:-}" == 1 && "${PGHOST:-}" == localhost ]] || {
  echo 'Recusado: defina QF_ENSAIO_DESCARTAVEL=1 e use PGHOST=localhost (nunca o banco hospedado).' >&2; exit 1; }
cd "$(dirname "$0")/../.."
db="qf_rc01_$$"; rest="qf_rc01_rest_$$"; scratch=$(mktemp -d); pid_lock=''
cleanup() {
  [[ -z "$pid_lock" ]] || { kill "$pid_lock" 2>/dev/null || true; wait "$pid_lock" 2>/dev/null || true; }
  dropdb --if-exists "$rest" >/dev/null 2>&1 || true
  dropdb --if-exists "$db" >/dev/null 2>&1 || true
  rm -rf "$scratch"
}
trap cleanup EXIT
fail() { echo "FALHA: $*" >&2; exit 1; }
q() { psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$db" "$@"; }

createdb "$db"
# Papéis são do servidor: se já existirem (outro banco descartável), pula só a criação deles.
sed -E '/^create role (anon|authenticated) nologin;$/d' supabase/tests/local_auth_stub.sql >"$scratch/stub.sql"
q -c "do \$\$ begin create role anon nologin; exception when duplicate_object then null; end \$\$;" \
  -c "do \$\$ begin create role authenticated nologin; exception when duplicate_object then null; end \$\$;" >/dev/null
q -f "$scratch/stub.sql" >/dev/null
TRACE=20261209000091_recurring_execution_trace.sql
for f in supabase/migrations/*.sql; do
  [[ "${f##*/}" < "$TRACE" ]] || continue
  if [[ "${f##*/}" == 20261203000037_transferencia_datada.sql ]]; then
    q -f supabase/tests/upgrade_transferencia_datada.sql >/dev/null 2>&1 || true
  fi
  q -f "$f" >/dev/null
done
[[ $(q -c "select to_regclass('public.recurring_execution_links') is null") == t ]] || fail 'estado anterior já tem a tabela'
echo 'OK: banco no estado anterior à 91 (sem recurring_execution_links).'

uid='00000000-0000-0000-0000-00000000c101'
t_sched='00000000-0000-0000-0000-00000000c111'   # executada pelo agendador antigo neste mês
t_agent='00000000-0000-0000-0000-00000000c112'   # executada pelo fluxo antigo do Agente neste mês
t_late='00000000-0000-0000-0000-00000000c113'    # vence no dia 28, ainda não executada
t_conf='00000000-0000-0000-0000-00000000c114'    # confirmada pela nova rota depois do upgrade
month=$(q -c "select to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM')")
today=$(q -c "select (now() at time zone 'America/Sao_Paulo')::date")
# t_conf vence 3 dias depois de hoje: fora do agendador de hoje, dentro da janela de 7 dias da confirmação.
conf_day=$(q -c "select least(extract(day from (now() at time zone 'America/Sao_Paulo')::date + 3)::int, 27)")
[[ $(q -c "select extract(day from (now() at time zone 'America/Sao_Paulo')::date)::int < 24") == t ]] \
  || fail 'rodar entre os dias 1 e 23 (o ensaio usa vencimentos no mesmo mês)'
login="select set_config('request.jwt.claim.sub','$uid',false), set_config('request.jwt.claims', json_build_object('sub','$uid','aal','aal2')::text, false); set role authenticated;"

q <<SQL
insert into auth.users(id) values ('$uid');
insert into auth.mfa_factors(user_id,status) values ('$uid','verified');
insert into public.recurring_tasks(id,user_id,description,value_cents,category,type,frequency,due_day,active) values
 ('$t_sched','$uid','Aluguel fictício',150001,'Moradia','saida','mensal',1,true),
 ('$t_late','$uid','Seguro fictício',12345,'Outros','saida','mensal',28,true);
SQL
# Agendador ANTIGO executa o que venceu até hoje (só t_sched; t_late vence no dia 28).
q -c "select public.run_due_recurring_tasks('$today'::date)" >/dev/null
# Tarefas criadas depois da rodada do agendador.
q -c "insert into public.recurring_tasks(id,user_id,description,value_cents,category,type,frequency,due_day,active) values
 ('$t_agent','$uid','Academia fictícia',9990,'Saúde','saida','mensal',1,true),
 ('$t_conf','$uid','Internet fictícia',10001,'Moradia','saida','mensal',$conf_day,true)" >/dev/null
# Execução legada pelo Agente: lançamento + marcador pela RPC antiga.
q -c "$login insert into public.transactions(description,value_cents,type,category,date,is_recurring) values ('Academia fictícia',9990,'saida','Saúde','$today',true);" >/dev/null
q -c "$login select public.mark_recurring_executed('$t_agent', (select id from public.transactions where description='Academia fictícia'), '$month');" >/dev/null

snap() { q -c "select string_agg(format('%s|%s|%s|%s|%s',description,value_cents,type,date,is_recurring),';' order by description,date) from public.transactions where user_id='$uid' and deleted_at is null"; }
marks() { q -c "select string_agg(id||'='||coalesce(last_executed_month,'-'),';' order by id) from public.recurring_tasks where user_id='$uid'"; }
before_tx=$(snap); before_marks=$(marks)
n_before=$(q -c "select count(*) from public.transactions where user_id='$uid'")
[[ "$n_before" == 2 ]] || fail "esperava 2 lançamentos legados, há $n_before"
echo "OK: estado legado com 2 lançamentos e marcadores ($before_marks)."

# --- upgrade ---
q -f "supabase/migrations/$TRACE" >/dev/null
for f in supabase/migrations/*.sql; do [[ "${f##*/}" > "$TRACE" ]] && q -f "$f" >/dev/null; done
[[ $(snap) == "$before_tx" && $(marks) == "$before_marks" ]] || fail 'upgrade alterou lançamentos ou marcadores'
[[ $(q -c "select count(*) from public.recurring_execution_links") == 0 ]] || fail 'upgrade inferiu vínculos (deveria ser sem backfill)'
echo 'OK: upgrade preserva lançamentos e marcadores e não inventa vínculos legados.'

# 1. agendador novo no mesmo dia: nada de duplicata para as legadas e nada para t_conf
[[ $(q -c "select public.run_due_recurring_tasks('$today'::date)") == 0 ]] || fail 'agendador executou algo hoje'
n=$(q -c "select count(*) from public.transactions where user_id='$uid' and description in ('Aluguel fictício','Academia fictícia')")
[[ "$n" == 2 ]] || fail "duplicou execução legada ($n)"
echo 'OK: agendador pós-upgrade não repete competências legadas.'
# rota nova sobre competência legada: recusa explícita, sem lançamento
if q -c "$login select public.execute_recurring_occurrence('$t_agent','$month',9990,'saida','Academia fictícia','Saúde',null)" >/dev/null 2>"$scratch/e"; then
  fail 'rota nova aceitou competência legada'
fi
grep -q 'origem não verificável\|já executada' "$scratch/e" || fail "erro inesperado: $(cat "$scratch/e")"
echo 'OK: confirmação nova recusa competência já executada no formato antigo (23505).'

# 2. timeout: sessão A trava a tarefa; B desiste por statement_timeout; A confirma; B repete.
call="select public.execute_recurring_occurrence('$t_conf','$month',10001,'saida','Internet fictícia','Moradia',null)"
( psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$db" <<SQL >"$scratch/a" 2>&1
begin; $login
select pg_advisory_lock(4242);
$call;
select pg_sleep(3);
commit;
SQL
) & pid_lock=$!
sleep 1.2
if psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$db" -c "set statement_timeout='800ms'; $login $call" >/dev/null 2>"$scratch/b"; then
  fail 'sessão B não esperou a trava'
fi
grep -q 'statement timeout' "$scratch/b" || fail "B falhou por outro motivo: $(cat "$scratch/b")"
wait "$pid_lock"; pid_lock=''
id_a=$(grep -E '^[0-9a-f-]{36}$' "$scratch/a" | head -1)
id_b=$(q -c "$login $call" | grep -E '^[0-9a-f-]{36}$')
[[ -n "$id_a" && "$id_a" == "$id_b" ]] || fail "retentativa devolveu outro id ($id_a / $id_b)"
id_c=$(q -c "$login $call" | grep -E '^[0-9a-f-]{36}$')
[[ "$id_c" == "$id_a" ]] || fail 'segunda retentativa mudou o id'
[[ $(q -c "select count(*) from public.transactions where user_id='$uid' and description='Internet fictícia' and deleted_at is null") == 1 ]] \
  || fail 'timeout gerou lançamento duplicado'
echo 'OK: timeout do cliente + retentativas devolvem o mesmo lançamento; uma ocorrência por tarefa/competência.'

# 3. agendador no dia 28 executa só a tarefa que vence nesse dia, uma vez
d28="${month}-28"
q -c "select public.run_due_recurring_tasks('$d28'::date)" >/dev/null
q -c "select public.run_due_recurring_tasks('$d28'::date)" >/dev/null
[[ $(q -c "select count(*) from public.transactions where user_id='$uid' and description='Seguro fictício'") == 1 ]] || fail 'dia 28 duplicou ou não executou'
[[ $(q -c "select count(*) from public.recurring_execution_links where origin='scheduler'") == 1 ]] || fail 'vínculo do agendador ausente'
echo 'OK: agendador pós-upgrade executa uma vez e registra a origem.'

# 4. exportação/restauração lógica depois do upgrade
pg_dump -Fc --no-owner "$db" >"$scratch/d.dump"
createdb "$rest"
# Qualquer erro de restauração reprova o ensaio (pg_restore seguiria adiante por padrão).
pg_restore --no-owner --exit-on-error -d "$rest" "$scratch/d.dump" 2>"$scratch/r" \
  || fail "restauração com erro: $(head -c 400 "$scratch/r")"
[[ ! -s "$scratch/r" ]] || fail "restauração emitiu avisos: $(head -c 400 "$scratch/r")"
cmp_sql="select (select count(*) from public.transactions)||'/'||(select count(*) from public.recurring_execution_links)||'/'||(select string_agg(conname,',' order by conname) from pg_constraint where conrelid='public.recurring_execution_links'::regclass)||'/'||(select count(*) from pg_policies where tablename='recurring_execution_links')"
a=$(q -c "$cmp_sql"); b=$(psql -X -qAt --dbname="$rest" -c "$cmp_sql")
[[ "$a" == "$b" ]] || fail "restauração difere: $a vs $b"
# Catálogo inteiro do esquema public (funções, permissões, políticas, gatilhos, visões...).
# Restrições à parte: a restauração reescreve parênteses de AND aninhados
# ("((a AND b) AND c)" vira "(a AND b AND c)"), mesmo significado. Elas são
# comparadas por nome e conteúdo sem parênteses e espaços.
sig() {
  local out; out=$(psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$1" -f supabase/tests/assinatura_catalogo_publico.sql) || fail "assinatura falhou em $1"
  [[ -n "$out" ]] || fail "assinatura vazia em $1"
  grep -v '^constraint|' <<<"$out" | md5sum
}
con_sql="select string_agg(cl.relname||'.'||co.conname||'|'||co.contype::text||'|'||regexp_replace(pg_get_constraintdef(co.oid), '[()[:space:]]', '', 'g'), E'\\n' order by cl.relname, co.conname) from pg_constraint co join pg_class cl on cl.oid=co.conrelid join pg_namespace ns on ns.oid=cl.relnamespace where ns.nspname='public'"
# Saída vazia (consulta com erro) reprova: nunca comparar dois vazios como iguais.
sig_a=$(sig "$db"); sig_b=$(sig "$rest")
con_a=$(q -c "$con_sql"); con_b=$(psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$rest" -c "$con_sql")
[[ -n "$con_a" && -n "$con_b" ]] || fail 'comparação de restrições sem resultado'
[[ "$sig_a" == "$sig_b" ]] || fail 'restauração difere na assinatura do catálogo public'
[[ "$con_a" == "$con_b" ]] || fail 'restauração difere nas restrições'
echo "OK: restauração preserva lançamentos, vínculos, restrições e políticas ($a) e o catálogo public inteiro."
echo 'RC01 ensaio local: PASS'
