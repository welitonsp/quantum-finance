-- Restaurar a cópia: repõe só o que falta, só para quem está logado, sem mexer
-- no que existe. E o titular lê apenas o próprio contador da IA.
-- Dados fictícios. Termina em ROLLBACK.
\set QUIET on
begin;
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000000a'),
  ('00000000-0000-0000-0000-00000000000b');
insert into public.ai_usage (user_id, day, calls) values
  ('00000000-0000-0000-0000-00000000000a', '2026-12-25', 3),
  ('00000000-0000-0000-0000-00000000000b', '2026-12-25', 7);
insert into public.debts (id, user_id, name, total_cents, remaining_cents, interest_rate, installments, due_day_of_month, start_date, category)
values ('00000000-0000-4000-8000-0000000000d2', '00000000-0000-0000-0000-00000000000b', 'Alheia', 1000, 1000, 0, 2, 5, '2026-01-01', 'emprestimo');
create function pg_temp.login(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, true);
$$;
grant execute on function pg_temp.login(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"aal":"aal2"}';
select pg_temp.login('00000000-0000-0000-0000-00000000000a') \g /dev/null

do $$
declare
  a constant uuid := '00000000-0000-0000-0000-00000000000a';
  v_acc jsonb := '[{"id":"00000000-0000-4000-8000-000000000001","user_id":"00000000-0000-0000-0000-00000000000b","name":"Conta A","type":"corrente","balance_cents":100,"created_at":"2000-01-01","coluna_estranha":1},
                   {"id":"00000000-0000-4000-8000-000000000002","name":"Conta B","type":"corrente","balance_cents":0}]';
  v_tx jsonb := '[{"id":"00000000-0000-4000-8000-000000000011","description":"Entre contas","value_cents":500,"type":"transferencia","category":"Transferência","date":"2026-12-01","from_account_id":"00000000-0000-4000-8000-000000000001","to_account_id":"00000000-0000-4000-8000-000000000002","is_recurring":false,"tags":[],"source":"manual","import_hash":"h","idempotency_key":"k","receipt_path":"00000000-0000-0000-0000-00000000000b/x.pdf"},
                  {"id":"00000000-0000-4000-8000-000000000012","description":"Excluída","value_cents":700,"type":"saida","category":"Outros","date":"2026-12-02","is_recurring":false,"tags":["x"],"source":"csv","deleted_at":"2026-12-03T00:00:00Z","receipt_path":"00000000-0000-0000-0000-00000000000a/y.pdf"}]';
begin
  if (select count(*) from public.ai_usage) <> 1 or (select calls from public.ai_usage) <> 3 then
    raise exception 'FALHA: contador da IA lido errado';
  end if;

  if public.restore_copy_rows('accounts', v_acc) <> 2 then raise exception 'FALHA: contas não repostas'; end if;
  if exists (select 1 from public.accounts where user_id <> a or created_at < now() - interval '1 minute') then
    raise exception 'FALHA: dono ou data do arquivo foram aceitos';
  end if;
  update public.accounts set name = 'Renomeada' where id = '00000000-0000-4000-8000-000000000001';
  if public.restore_copy_rows('accounts', v_acc) <> 0
     or not exists (select 1 from public.accounts where name = 'Renomeada') then
    raise exception 'FALHA: repetir mudou o que já existia';
  end if;

  if public.restore_copy_rows('transactions', v_tx) <> 2 then raise exception 'FALHA: lançamentos não repostos'; end if;
  if exists (select 1 from public.transactions where import_hash is not null or idempotency_key is not null) then
    raise exception 'FALHA: controle interno veio do arquivo';
  end if;
  if (select receipt_path from public.transactions where description = 'Entre contas') is not null
     or (select receipt_path from public.transactions where description = 'Excluída') is null
     or (select deleted_at from public.transactions where description = 'Excluída') is null then
    raise exception 'FALHA: comprovante ou exclusão errados';
  end if;
  if (select count(*) from public.transaction_history where origin = 'import') <> 2 then
    raise exception 'FALHA: a restauração não ficou no histórico';
  end if;
  insert into public.transactions (description, value_cents, type, category, date) values ('Depois', 1, 'saida', 'Outros', '2026-12-04');
  if not exists (select 1 from public.transaction_history where origin = 'manual') then
    raise exception 'FALHA: a origem da restauração vazou para a gravação seguinte';
  end if;

  -- mês já lançado volta marcado, para o agendador não repetir
  perform public.restore_copy_rows('recurring_tasks', '[{"id":"00000000-0000-4000-8000-000000000021","description":"Fixa","value_cents":100,"category":"Moradia","type":"saida","frequency":"mensal","due_day":5,"active":true,"last_executed_month":"2026-12","business_day_rule":"nenhum","auto_post":true}]');
  if (select last_executed_month from public.recurring_tasks) is distinct from '2026-12' then
    raise exception 'FALHA: último mês lançado se perdeu';
  end if;

  begin
    perform public.restore_copy_rows('debt_payments', '[{"id":"00000000-0000-4000-8000-000000000031","debt_id":"00000000-0000-4000-8000-0000000000d2","amount_cents":1,"applied_cents":1,"paid_on":"2026-12-01"}]');
    raise exception 'FALHA: pagamento em dívida alheia aceito';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.restore_copy_rows('transaction_history', '[{"id":1}]');
    raise exception 'FALHA: trilha de histórico aceita';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.restore_copy_rows('app_allowed_users', '[{"user_id":"00000000-0000-0000-0000-00000000000b"}]');
    raise exception 'FALHA: tabela de acesso aceita';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.restore_copy_rows('accounts', (select jsonb_agg('{"name":"x"}'::jsonb) from generate_series(1, 501)));
    raise exception 'FALHA: lote grande aceito';
  exception when invalid_parameter_value then null; end;
end $$;

-- o id de outra pessoa não é sobrescrito nem lido
select pg_temp.login('00000000-0000-0000-0000-00000000000b') \g /dev/null
do $$ begin
  if public.restore_copy_rows('accounts', '[{"id":"00000000-0000-4000-8000-000000000001","name":"Tomada","type":"corrente","balance_cents":9}]') <> 0
     or exists (select 1 from public.accounts) then
    raise exception 'FALHA: alcançou conta alheia';
  end if;
end $$;

-- sem segundo fator, nada
set local request.jwt.claims = '{"aal":"aal1"}';
do $$ begin
  perform public.restore_copy_rows('accounts', '[{"name":"x","type":"corrente"}]');
  raise exception 'FALHA: restaurou sem segundo fator';
exception when insufficient_privilege then null; end $$;
rollback;
