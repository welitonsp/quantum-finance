-- Synthetic data only. Executed by Supabase SQL (RLS) on ephemeral PostgreSQL.
\set QUIET on
begin;

insert into auth.users(id) values
 ('00000000-0000-0000-0000-0000000008a1'),
 ('00000000-0000-0000-0000-0000000008a2');
insert into public.accounts (id,user_id,name,type,balance_cents,opening_date) values
 ('00000000-0000-0000-0000-0000000008c1','00000000-0000-0000-0000-0000000008a1','Conta teste','corrente',0,'2020-01-01');
insert into public.recurring_tasks (id,user_id,description,value_cents,category,type,frequency,due_day,active,account_id) values
 ('00000000-0000-0000-0000-0000000008b1','00000000-0000-0000-0000-0000000008a1','Origem teste',12345,'Moradia','saida','mensal',1,true,'00000000-0000-0000-0000-0000000008c1'),
 ('00000000-0000-0000-0000-0000000008b2','00000000-0000-0000-0000-0000000008a2','Outra origem',777,'Outros','entrada','mensal',1,true,null),
 ('00000000-0000-0000-0000-0000000008b3','00000000-0000-0000-0000-0000000008a1','Agendada teste',10001,'Moradia','saida','mensal',1,true,null),
 ('00000000-0000-0000-0000-0000000008b4','00000000-0000-0000-0000-0000000008a1','Legado teste',999,'Outros','saida','mensal',1,true,null);
update public.recurring_tasks set last_executed_month = to_char((now() at time zone 'America/Sao_Paulo')::date,'YYYY-MM')
where id = '00000000-0000-0000-0000-0000000008b4';

-- The database role, not the caller-supplied boolean, controls the ledger.
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000008a1',true) \g /dev/null
select set_config('request.jwt.claims','{"aal":"aal1"}',true) \g /dev/null
do $$
declare
  m text := to_char((now() at time zone 'America/Sao_Paulo')::date,'YYYY-MM');
begin
  begin
    perform public.execute_recurring_occurrence('00000000-0000-0000-0000-0000000008b1',m,12345,'saida','Origem teste','Moradia','00000000-0000-0000-0000-0000000008c1');
    raise exception 'FALHA: AAL1 criou execução';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"aal":"aal2"}',true) \g /dev/null
do $$
declare
  m text := to_char((now() at time zone 'America/Sao_Paulo')::date,'YYYY-MM');
  task uuid := '00000000-0000-0000-0000-0000000008b1';
  acct uuid := '00000000-0000-0000-0000-0000000008c1';
  t uuid;
begin
  begin
    perform public.execute_recurring_occurrence('00000000-0000-0000-0000-0000000008b2',m,777,'entrada','Outra origem','Outros',null);
    raise exception 'FALHA: executou recorrência alheia';
  exception when sqlstate 'P0002' then null;
  end;
  begin
    perform public.execute_recurring_occurrence(task,m,12346,'saida','Origem teste','Moradia',acct);
    raise exception 'FALHA: aceitou snapshot divergente';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.execute_recurring_occurrence('00000000-0000-0000-0000-0000000008b4',m,999,'saida','Legado teste','Outros',null);
    raise exception 'FALHA: relançou competência legada sem vínculo';
  exception when unique_violation then null;
  end;
  t := public.execute_recurring_occurrence(task,m,12345,'saida','Origem teste','Moradia',acct);
  if t is null or public.execute_recurring_occurrence(task,m,12345,'saida','Origem teste','Moradia',acct) is distinct from t then
    raise exception 'FALHA: replay não retornou a transação original';
  end if;
  if (select count(*) from public.recurring_execution_links where origin_task_id=task) <> 1
    or not exists (select 1 from public.recurring_execution_links where origin_task_id=task and transaction_id=t
      and occurrence_month=m and value_cents=12345 and origin='atomic_confirmation')
    or not exists (select 1 from public.transactions where id=t and value_cents=12345 and account_id=acct and is_recurring)
    or (select last_executed_month from public.recurring_tasks where id=task) is distinct from m then
    raise exception 'FALHA: execução/vínculo/marcador inconsistentes';
  end if;
  begin
    perform public.execute_recurring_occurrence(task,m,12345,'saida','Outra descrição','Moradia',acct);
    raise exception 'FALHA: aceitou replay divergente';
  exception when unique_violation then null;
  end;
  begin
    insert into public.recurring_execution_links
      (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, origin)
    values (auth.uid(),task,task,'2099-01',gen_random_uuid(),null,1,'saida','X','X','scheduler');
    raise exception 'FALHA: usuário escreveu ledger';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.recurring_execution_links set value_cents=1 where origin_task_id=task;
    raise exception 'FALHA: usuário alterou ledger';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.recurring_execution_links where origin_task_id=task;
    raise exception 'FALHA: usuário removeu ledger';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000008a2',true) \g /dev/null
do $$ begin
  if exists (select 1 from public.recurring_execution_links) then
    raise exception 'FALHA: vazamento entre usuários';
  end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000008a1',true) \g /dev/null
select set_config('request.jwt.claims','{"aal":"aal1"}',true) \g /dev/null
do $$ begin
  if exists (select 1 from public.recurring_execution_links) then
    raise exception 'FALHA: AAL1 leu ledger';
  end if;
end $$;
reset role;

do $$
declare
  today date := (now() at time zone 'America/Sao_Paulo')::date;
  m text := to_char(today,'YYYY-MM');
  task uuid := '00000000-0000-0000-0000-0000000008b1';
  scheduled uuid := '00000000-0000-0000-0000-0000000008b3';
  t uuid;
begin
  perform public.run_due_recurring_tasks(today);
  perform public.run_due_recurring_tasks(today);
  if (select count(*) from public.recurring_execution_links where origin_task_id=scheduled) <> 1
    or not exists (select 1 from public.recurring_execution_links l join public.transactions x on x.id=l.transaction_id
      where l.origin_task_id=scheduled and l.origin='scheduler' and l.occurrence_month=m and x.value_cents=10001) then
    raise exception 'FALHA: agendador sem vínculo ou não idempotente';
  end if;
  if (select count(*) from public.recurring_execution_links where origin_task_id=task) <> 1
    or exists (select 1 from public.recurring_execution_links where origin_task_id='00000000-0000-0000-0000-0000000008b4') then
    raise exception 'FALHA: agendador duplicou confirmação ou fabricou histórico';
  end if;
  -- A FK composta impede atribuir transação alheia mesmo com privilégio.
  insert into public.transactions (user_id, description, value_cents, type, category, date)
  values ('00000000-0000-0000-0000-0000000008a2','Sem vínculo',1,'entrada','Outros',today)
  returning id into t;
  begin
    insert into public.recurring_execution_links
      (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, origin)
    values ('00000000-0000-0000-0000-0000000008a2', task, task, '2099-01',gen_random_uuid(),null,1,'saida','X','X','scheduler');
    raise exception 'FALHA: FK de tarefa aceitou outro dono';
  exception when foreign_key_violation then null;
  end;
  -- A transação também tem FK composta: não pode cruzar donos.
  begin
    insert into public.recurring_execution_links
      (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, origin)
    values ('00000000-0000-0000-0000-0000000008a1', scheduled, scheduled, '2099-01', t, t, 1,'entrada','X','X','scheduler');
    raise exception 'FALHA: FK de transação aceitou outro dono';
  exception when foreign_key_violation then null;
  end;
  -- Delete de tarefa preserva o ID original; delete de transação também.
  select transaction_id into t from public.recurring_execution_links where origin_task_id=task;
  delete from public.recurring_tasks where id=task;
  delete from public.transactions where id=t;
  if not exists (select 1 from public.recurring_execution_links where origin_task_id=task and origin_transaction_id=t
    and task_id is null and transaction_id is null and value_cents=12345) then
    raise exception 'FALHA: exclusão apagou rastreabilidade';
  end if;
  if has_table_privilege('anon','public.recurring_execution_links','select')
    or has_function_privilege('anon','public.execute_recurring_occurrence(uuid,text,bigint,text,text,text,uuid)','execute')
    or has_function_privilege('anon','public.execute_recurring_occurrence(uuid,text,bigint,text,text,text,uuid,uuid)','execute')
    or has_function_privilege('authenticated','public.run_due_recurring_tasks(date)','execute') then
    raise exception 'FALHA: privilégios excessivos';
  end if;
end $$;
rollback;
\echo 'rls_recurring_execution_trace: OK'
