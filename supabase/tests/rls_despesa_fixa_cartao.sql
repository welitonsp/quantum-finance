-- Testes da despesa fixa no cartão: o cartão tem de ser do próprio dono,
-- só despesa (saída) e sem conta junto, o agendador lança no cartão, o
-- 1 toque aceita só lançamento do mesmo cartão e apagar o cartão não apaga
-- a despesa fixa.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_despesa_fixa_cartao.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000e1'),
  ('00000000-0000-0000-0000-0000000000e2');
insert into auth.mfa_factors (user_id, status)
select id, 'verified' from auth.users
where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-00000000a0e1', '00000000-0000-0000-0000-0000000000e1', 'Corrente', 'corrente', 0, '2026-01-01');
insert into public.credit_cards (id, user_id, name, closing_day, due_day) values
  ('00000000-0000-0000-0000-00000000c0e1', '00000000-0000-0000-0000-0000000000e1', 'Meu cartão', 29, 10),
  ('00000000-0000-0000-0000-00000000c0e2', '00000000-0000-0000-0000-0000000000e2', 'Alheio',     29, 10);

insert into public.recurring_tasks (id, user_id, description, value_cents, category, type, frequency, due_day, card_id) values
  ('00000000-0000-0000-0000-0000000f0e01', '00000000-0000-0000-0000-0000000000e1', 'Streaming', 3990, 'Lazer', 'saida', 'mensal', 5, '00000000-0000-0000-0000-00000000c0e1');

-- cartão de outro usuário é recusado pela FK composta
do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, due_day, card_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Invasora', 100, 'Outros', 1, '00000000-0000-0000-0000-00000000c0e2');
  raise exception 'FALHA: aceitou cartão de outro usuário';
exception when foreign_key_violation then null;
end $$;

-- receita no cartão é recusada
do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, type, due_day, card_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Receita', 100, 'Outros', 'entrada', 1, '00000000-0000-0000-0000-00000000c0e1');
  raise exception 'FALHA: aceitou receita no cartão';
exception when check_violation then null;
end $$;

-- conta e cartão juntos é recusado
do $$ begin
  insert into public.recurring_tasks (user_id, description, value_cents, category, due_day, account_id, card_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Duas', 100, 'Outros', 1,
          '00000000-0000-0000-0000-00000000a0e1', '00000000-0000-0000-0000-00000000c0e1');
  raise exception 'FALHA: aceitou conta e cartão juntos';
exception when check_violation then null;
end $$;

-- o agendador lança no cartão, sem conta, e guarda o cartão no vínculo
do $$
declare n int; v_tx uuid;
begin
  n := public.run_due_recurring_tasks('2026-03-05');
  if n <> 1 then raise exception 'FALHA: esperava 1 lançamento, veio %', n; end if;
  select id into v_tx from public.transactions where description = 'Streaming';
  if (select card_id from public.transactions where id = v_tx) is distinct from '00000000-0000-0000-0000-00000000c0e1'::uuid
     or (select account_id from public.transactions where id = v_tx) is not null
     or (select paid_invoice_month from public.transactions where id = v_tx) is not null then
    raise exception 'FALHA: lançamento fora do cartão';
  end if;
  if (select card_origin_id from public.recurring_execution_links where transaction_id = v_tx)
     is distinct from '00000000-0000-0000-0000-00000000c0e1'::uuid then
    raise exception 'FALHA: vínculo sem o cartão';
  end if;
end $$;

-- 1 toque: lançamento sem o cartão é recusado, com o cartão é aceito
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
with t as (
  insert into public.transactions (user_id, description, value_cents, type, category, date)
  values ('00000000-0000-0000-0000-0000000000e1', 'Streaming', 3990, 'saida', 'Lazer', current_date)
  returning id
) insert into ids select 'sem_cartao', id from t;
with t as (
  insert into public.transactions (user_id, description, value_cents, type, category, date, card_id)
  values ('00000000-0000-0000-0000-0000000000e1', 'Streaming', 3990, 'saida', 'Lazer', current_date, '00000000-0000-0000-0000-00000000c0e1')
  returning id
) insert into ids select 'com_cartao', id from t;

set local role authenticated;
select set_config('request.jwt.claims', '{"aal":"aal2"}', true) \g /dev/null
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true) \g /dev/null

do $$
declare
  v_cur text := to_char((now() at time zone 'America/Sao_Paulo')::date, 'YYYY-MM');
begin
  begin
    perform public.mark_recurring_executed('00000000-0000-0000-0000-0000000f0e01', (select v from ids where k = 'sem_cartao'), v_cur);
    raise exception 'FALHA: aceitou lançamento fora do cartão';
  exception when sqlstate '22023' then null;
  end;
  perform public.mark_recurring_executed('00000000-0000-0000-0000-0000000f0e01', (select v from ids where k = 'com_cartao'), v_cur);
  if (select last_executed_month from public.recurring_tasks where id = '00000000-0000-0000-0000-0000000f0e01') <> v_cur then
    raise exception 'FALHA: mês não marcado';
  end if;
end $$;

reset role;

-- apagar o cartão zera o cartão da despesa fixa, sem apagar a despesa fixa
delete from public.transactions where card_id = '00000000-0000-0000-0000-00000000c0e1';
delete from public.credit_cards where id = '00000000-0000-0000-0000-00000000c0e1';
do $$ begin
  if not exists (select 1 from public.recurring_tasks where id = '00000000-0000-0000-0000-0000000f0e01' and card_id is null) then
    raise exception 'FALHA: apagar o cartão não zerou card_id da despesa fixa';
  end if;
end $$;

rollback;
\echo 'rls_despesa_fixa_cartao: OK'
