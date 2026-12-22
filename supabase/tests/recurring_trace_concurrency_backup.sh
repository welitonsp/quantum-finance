#!/usr/bin/env bash
# Real independent PostgreSQL connections; only disposable CI service.
set -euo pipefail
umask 077
[[ "${CI:-}" == true && "${PGHOST:-}" == localhost && "${PGUSER:-}" == postgres &&
   -z "${PGHOSTADDR:-}" && -z "${PGSERVICE:-}" &&
   "${QF_POSTGRES_CONTAINER:-}" =~ ^[a-f0-9]{64}$ ]] || {
  echo 'Requires disposable PostgreSQL CI service.' >&2; exit 1;
}
base="qf_trace_source_$$"
restored="qf_trace_restore_$$"
scratch=$(mktemp -d)
archive="$scratch/trace.dump"
pid_a=''
pid_b=''
cleanup() {
  [[ -z "$pid_a" ]] || { kill "$pid_a" 2>/dev/null || true; wait "$pid_a" 2>/dev/null || true; }
  [[ -z "$pid_b" ]] || { kill "$pid_b" 2>/dev/null || true; wait "$pid_b" 2>/dev/null || true; }
  dropdb --if-exists --maintenance-db=postgres "$restored" >/dev/null 2>&1 || true
  dropdb --if-exists --maintenance-db=postgres "$base" >/dev/null 2>&1 || true
  rm -rf "$scratch"
}
trap cleanup EXIT
createdb --maintenance-db=postgres --template=postgres "$base"
q() { psql -X -qAt -v ON_ERROR_STOP=1 --dbname="$base" "$@"; }
uid='00000000-0000-0000-0000-000000008901'
task1='00000000-0000-0000-0000-000000008911'
task2='00000000-0000-0000-0000-000000008912'
task3='00000000-0000-0000-0000-000000008913'
task4='00000000-0000-0000-0000-000000008914'
month=$(q -c "select to_char(now() at time zone 'America/Sao_Paulo','YYYY-MM')")
today=$(q -c "select (now() at time zone 'America/Sao_Paulo')::date")
q -c "insert into auth.users(id) values ('$uid')"
fixture() {
  q -c "insert into public.recurring_tasks(id,user_id,description,value_cents,category,type,frequency,due_day,active) values ('$1','$uid','Trace CI',12345,'Outros','saida','mensal',1,true)"
}
rpc() {
  printf "%s" "select public.execute_recurring_occurrence('$1','$month',12345,'saida','Trace CI','Outros',null);"
}
run_rpc() {
  local task="$1" hold="$2" app="$3"
  PGAPPNAME="$app" q <<SQL
begin;
set local lock_timeout='20s';
set local statement_timeout='30s';
set local role authenticated;
set local request.jwt.claim.sub='$uid';
set local request.jwt.claims='{"aal":"aal2"}';
$(rpc "$task")
select pg_sleep($hold);
commit;
SQL
}
run_scheduler() {
  local hold="$1" app="$2"
  PGAPPNAME="$app" q <<SQL
begin;
set local lock_timeout='20s';
set local statement_timeout='30s';
select public.run_due_recurring_tasks('$today');
select pg_sleep($hold);
commit;
SQL
}
await_state() {
  local app="$1" wait_type="$2" event="$3"
  for attempt in $(seq 1 100); do
    if [[ "$(q -c "select exists(select 1 from pg_stat_activity where application_name='$app' and datname=current_database() and wait_event_type='$wait_type' and wait_event='$event')")" == t ]]; then return 0; fi
    sleep .05
  done
  echo "Expected concurrent state not observed: $app $wait_type/$event" >&2
  return 1
}
assert_one() {
  local task="$1"
  [[ "$(q -c "select count(*) from public.recurring_execution_links l join public.transactions t on t.id=l.transaction_id and t.user_id=l.user_id join public.recurring_tasks r on r.id=l.task_id and r.user_id=l.user_id where l.origin_task_id='$task' and l.occurrence_month='$month' and l.value_cents=12345 and t.value_cents=12345 and r.last_executed_month='$month'")" == 1 ]]
}
uuid_from() { grep -E '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' "$1"; }
fixture "$task1"
run_rpc "$task1" 8 qf_trace_a >"$scratch/a" & pid_a=$!
await_state qf_trace_a Timeout PgSleep
run_rpc "$task1" 0 qf_trace_b >"$scratch/b" & pid_b=$!
await_state qf_trace_b Lock transactionid
wait "$pid_a"; pid_a=''
wait "$pid_b"; pid_b=''
[[ "$(uuid_from "$scratch/a")" == "$(uuid_from "$scratch/b")" ]]
assert_one "$task1"
[[ "$(q -c "select count(*) from public.transactions where user_id='$uid'")" == 1 ]]
echo 'PASS: RPC/RPC blocked on real transaction lock, same transaction ID.'

fixture "$task2"
run_rpc "$task2" 8 qf_trace_a >"$scratch/a" & pid_a=$!
await_state qf_trace_a Timeout PgSleep
run_scheduler 0 qf_trace_b >"$scratch/b"
[[ "$(grep -E '^[0-9]+$' "$scratch/b")" == 0 ]]
wait "$pid_a"; pid_a=''
assert_one "$task2"
[[ "$(q -c "select count(*) from public.transactions where user_id='$uid'")" == 2 ]]
echo 'PASS: RPC first; scheduler skips locked task without duplicate.'

fixture "$task3"
run_scheduler 8 qf_trace_a >"$scratch/a" & pid_a=$!
await_state qf_trace_a Timeout PgSleep
run_rpc "$task3" 0 qf_trace_b >"$scratch/b" & pid_b=$!
await_state qf_trace_b Lock transactionid
wait "$pid_a"; pid_a=''
wait "$pid_b"; pid_b=''
[[ "$(grep -E '^[0-9]+$' "$scratch/a")" == 1 ]]
[[ "$(uuid_from "$scratch/b")" == "$(q -c "select transaction_id from public.recurring_execution_links where origin_task_id='$task3'")" ]]
assert_one "$task3"
[[ "$(q -c "select count(*) from public.transactions where user_id='$uid'")" == 3 ]]
echo 'PASS: scheduler first; RPC returns existing execution.'

# Fault injection after transaction INSERT: rollback must remove transaction,
# link and marker (including scheduler per-task exception handling).
fixture "$task4"
q <<'SQL'
create function public.qf_ci_fail_trace() returns trigger language plpgsql set search_path='' as $$
begin
  if new.origin_task_id='00000000-0000-0000-0000-000000008914' then
    raise exception 'CI injected failure' using errcode='23514';
  end if;
  return new;
end $$;
create trigger qf_ci_fail_trace before insert on public.recurring_execution_links
for each row execute function public.qf_ci_fail_trace();
SQL
if run_rpc "$task4" 0 qf_trace_a >"$scratch/fail" 2>&1; then
  echo 'Injected RPC failure did not fail' >&2; exit 1
fi
grep -q 'CI injected failure' "$scratch/fail"
[[ "$(q -c "select public.run_due_recurring_tasks('$today')")" == 0 ]]
[[ "$(q -c "select count(*) from public.transactions where user_id='$uid'")" == 3 ]]
[[ "$(q -c "select count(*) from public.recurring_execution_links where origin_task_id='$task4'")" == 0 ]]
[[ "$(q -c "select last_executed_month is null from public.recurring_tasks where id='$task4'")" == t ]]
q -c 'drop trigger qf_ci_fail_trace on public.recurring_execution_links; drop function public.qf_ci_fail_trace();'
run_rpc "$task4" 0 qf_trace_a >"$scratch/retry"
assert_one "$task4"
[[ "$(q -c "select count(*) from public.transactions where user_id='$uid'")" == 4 ]]
echo 'PASS: failure rolls back transaction, link, marker; subsequent retry succeeds.'

# Preserve a historical reference with both live FKs cleared.
q -c "delete from public.recurring_tasks where id='$task1'; delete from public.transactions where id=(select transaction_id from public.recurring_execution_links where origin_task_id='$task1')"
[[ "$(q -c "select count(*) from public.recurring_execution_links where origin_task_id='$task1' and task_id is null and transaction_id is null")" == 1 ]]
fingerprint() {
  psql -X -v ON_ERROR_STOP=1 -At --dbname="$1" <<'SQL'
select md5(concat_ws('|',
  (select jsonb_agg(to_jsonb(u) order by id) from auth.users u),
  (select jsonb_agg(to_jsonb(r) order by id) from public.recurring_tasks r),
  (select jsonb_agg(to_jsonb(t) order by id) from public.transactions t),
  (select jsonb_agg(to_jsonb(l) order by user_id,origin_task_id,occurrence_month) from public.recurring_execution_links l),
  (select jsonb_agg(to_jsonb(h) order by id) from public.transaction_history h),
  (select jsonb_agg(to_jsonb(p) order by policyname) from pg_policies p where schemaname='public' and tablename='recurring_execution_links'),
  (select jsonb_agg(pg_get_constraintdef(oid) order by conname) from pg_constraint where conrelid='public.recurring_execution_links'::regclass),
  pg_get_functiondef('public.execute_recurring_occurrence(uuid,text,bigint,text,text,text,uuid)'::regprocedure),
  pg_get_functiondef('public.execute_recurring_occurrence(uuid,text,bigint,text,text,text,uuid,uuid)'::regprocedure),
  pg_get_functiondef('public.run_due_recurring_tasks(date)'::regprocedure),
  pg_get_functiondef('public.mark_recurring_executed(uuid,uuid,text)'::regprocedure),
  has_table_privilege('authenticated','public.recurring_execution_links','select'),
  has_table_privilege('authenticated','public.recurring_execution_links','insert'),
  has_table_privilege('anon','public.recurring_execution_links','select')));
SQL
}
before=$(fingerprint "$base")
docker exec -i "$QF_POSTGRES_CONTAINER" pg_dump -U postgres --format=custom --dbname="$base" > "$archive"
test -s "$archive"
createdb --maintenance-db=postgres --template=template0 "$restored"
docker exec -i "$QF_POSTGRES_CONTAINER" pg_restore -U postgres --exit-on-error --single-transaction --dbname="$restored" < "$archive"
after=$(fingerprint "$restored")
[[ "$before" =~ ^[a-f0-9]{32}$ && "$before" == "$after" ]]
psql -X -v ON_ERROR_STOP=1 --dbname="$restored" <<SQL
begin;
set local role authenticated;
set local request.jwt.claim.sub='$uid';
set local request.jwt.claims='{"aal":"aal2"}';
do \$\$ begin
  if (select count(*) from public.recurring_execution_links) <> 4 then raise exception 'Restored owner ledger incomplete'; end if;
  if not exists (select 1 from public.recurring_execution_links where origin_task_id='$task1' and task_id is null and transaction_id is null) then raise exception 'Restored tombstone missing'; end if;
end \$\$;
set local request.jwt.claims='{"aal":"aal1"}';
do \$\$ begin
  if exists (select 1 from public.recurring_execution_links) then raise exception 'Restored MFA bypass'; end if;
end \$\$;
rollback;
SQL
echo 'PASS: logical backup/restore preserves data, historical links, constraints, policies, functions and permissions.'
