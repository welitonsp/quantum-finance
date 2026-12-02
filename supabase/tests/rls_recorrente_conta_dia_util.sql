-- Testes de recorrente com conta e dia útil: Páscoa e feriados nacionais,
-- ajuste postergar/antecipar sem trocar de mês, agendador lança na data
-- ajustada e na conta da recorrente, conta só do próprio dono.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_recorrente_conta_dia_util.sql
\set QUIET on
begin;

do $$
begin
  if public.pascoa(2024) <> '2024-03-31' or public.pascoa(2025) <> '2025-04-20' or public.pascoa(2026) <> '2026-04-05' then
    raise exception 'FALHA: data da Páscoa';
  end if;
  if not public.feriado_nacional('2026-02-17') then raise exception 'FALHA: Carnaval (terça)'; end if;
  if not public.feriado_nacional('2026-04-03') then raise exception 'FALHA: Sexta-feira Santa'; end if;
  if not public.feriado_nacional('2026-06-04') then raise exception 'FALHA: Corpus Christi'; end if;
  if not public.feriado_nacional('2026-11-20') then raise exception 'FALHA: Consciência Negra'; end if;
  if public.feriado_nacional('2023-11-20') then raise exception 'FALHA: Consciência Negra antes de 2024'; end if;
  if public.feriado_nacional('2026-03-10') then raise exception 'FALHA: dia comum virou feriado'; end if;

  -- sábado 14/02/2026, Carnaval 16 e 17: postergar vai a 18, antecipar a 13
  if public.ajustar_dia_util('2026-02-14', 'postergar') <> '2026-02-18' then raise exception 'FALHA: postergar no Carnaval'; end if;
  if public.ajustar_dia_util('2026-02-14', 'antecipar') <> '2026-02-13' then raise exception 'FALHA: antecipar'; end if;
  if public.ajustar_dia_util('2026-02-14', 'nenhum')    <> '2026-02-14' then raise exception 'FALHA: nenhum mudou a data'; end if;
  if public.ajustar_dia_util('2026-03-10', 'postergar') <> '2026-03-10' then raise exception 'FALHA: dia útil mudou'; end if;
  -- domingo 31/05: o próximo útil é junho, então volta para sexta 29/05
  if public.ajustar_dia_util('2026-05-31', 'postergar') <> '2026-05-29' then raise exception 'FALHA: postergar trocou de mês'; end if;
  -- sábado 01/08: o útil anterior é julho, então vai para segunda 03/08
  if public.ajustar_dia_util('2026-08-01', 'antecipar') <> '2026-08-03' then raise exception 'FALHA: antecipar trocou de mês'; end if;
  -- dia 31 em fevereiro vira 28 (sábado) e depois sexta 27
  if public.recurring_due_date(31, 'antecipar', '2026-02-01') <> '2026-02-27' then raise exception 'FALHA: 31 de fevereiro'; end if;
end $$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000d1'),
  ('00000000-0000-0000-0000-0000000000d2');

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-00000000a0d1', '00000000-0000-0000-0000-0000000000d1', 'Corrente', 'corrente', 0, '2026-01-01'),
  ('00000000-0000-0000-0000-00000000a0d2', '00000000-0000-0000-0000-0000000000d2', 'Alheia',   'corrente', 0, '2026-01-01');

insert into public.recurring_tasks (user_id, description, value_cents, category, type, frequency, due_day, account_id, business_day_rule) values
  ('00000000-0000-0000-0000-0000000000d1', 'Boleto',  10000,  'Moradia', 'saida',   'mensal', 14, '00000000-0000-0000-0000-00000000a0d1', 'postergar'),
  ('00000000-0000-0000-0000-0000000000d1', 'Salário', 500000, 'Salário', 'entrada', 'mensal', 14, '00000000-0000-0000-0000-00000000a0d1', 'antecipar'),
  ('00000000-0000-0000-0000-0000000000d1', 'Antiga',  2000,   'Outros',  'saida',   'mensal', 14, null, default);

-- conta de outro usuário é recusada pela FK composta
do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, due_day, account_id)
  values ('00000000-0000-0000-0000-0000000000d1', 'Invasora', 100, 'Outros', 1, '00000000-0000-0000-0000-00000000a0d2');
  raise exception 'FALHA: aceitou conta de outro usuário';
exception when foreign_key_violation then null;
end $$;

do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, due_day, business_day_rule)
  values ('00000000-0000-0000-0000-0000000000d1', 'Regra ruim', 100, 'Outros', 1, 'sempre');
  raise exception 'FALHA: aceitou regra de dia útil inválida';
exception when check_violation then null;
end $$;

do $$
declare n int;
begin
  -- sexta 13/02: só o salário (antecipado de 14 para 13) vence
  n := public.run_due_recurring_tasks('2026-02-13');
  if n <> 1 then raise exception 'FALHA: esperava 1 lançamento em 13/02, veio %', n; end if;
  if (select date from public.transactions where description = 'Salário') <> '2026-02-13' then
    raise exception 'FALHA: salário fora da data antecipada';
  end if;
  if (select account_id from public.transactions where description = 'Salário') <> '00000000-0000-0000-0000-00000000a0d1' then
    raise exception 'FALHA: lançamento sem a conta da recorrente';
  end if;

  -- sábado 14/02: a antiga (sem regra) vence; o boleto foi para quarta 18
  n := public.run_due_recurring_tasks('2026-02-14');
  if n <> 1 then raise exception 'FALHA: esperava só a antiga em 14/02, veio %', n; end if;
  if (select account_id from public.transactions where description = 'Antiga') is not null then
    raise exception 'FALHA: recorrente sem conta ganhou conta';
  end if;
  n := public.run_due_recurring_tasks('2026-02-17');
  if n <> 0 then raise exception 'FALHA: boleto lançado no Carnaval'; end if;
  n := public.run_due_recurring_tasks('2026-02-18');
  if n <> 1 then raise exception 'FALHA: boleto não lançado em 18/02'; end if;
  if (select date from public.transactions where description = 'Boleto') <> '2026-02-18' then
    raise exception 'FALHA: boleto fora da data postergada';
  end if;
end $$;

-- apagar a conta zera a conta da recorrente, sem apagar a recorrente
delete from public.transactions where account_id = '00000000-0000-0000-0000-00000000a0d1';
delete from public.accounts where id = '00000000-0000-0000-0000-00000000a0d1';
do $$ begin
  if (select count(*) from public.recurring_tasks where user_id = '00000000-0000-0000-0000-0000000000d1') <> 3
     or exists (select 1 from public.recurring_tasks where account_id is not null) then
    raise exception 'FALHA: apagar a conta não zerou account_id da recorrente';
  end if;
end $$;

rollback;
\echo 'rls_recorrente_conta_dia_util: OK'
