-- Lembrete de extrato atrasado: conta e cartão há mais de 7 dias sem
-- lançamento novo, um aviso por semana, só com quantidades e só para quem
-- tem aparelho. Dados fictícios.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_lembrete_extrato.sql
\set QUIET on
begin;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000e1101'), ('00000000-0000-0000-0000-0000000e1102'), ('00000000-0000-0000-0000-0000000e1103');

insert into public.accounts (id, user_id, name, type, balance_cents, opening_date) values
  ('00000000-0000-0000-0000-0000000e11a1', '00000000-0000-0000-0000-0000000e1101', 'Corrente',  'corrente', 0, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000e11a2', '00000000-0000-0000-0000-0000000e1101', 'Poupança',  'corrente', 0, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000e11a3', '00000000-0000-0000-0000-0000000e1101', 'Sem uso',   'corrente', 0, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000e11a9', '00000000-0000-0000-0000-0000000e1102', 'Em dia',    'corrente', 0, '2020-01-01'),
  ('00000000-0000-0000-0000-0000000e11a8', '00000000-0000-0000-0000-0000000e1103', 'Sem aparelho', 'corrente', 0, '2020-01-01');
insert into public.credit_cards (id, user_id, name, closing_day, due_day) values
  ('00000000-0000-0000-0000-0000000e11c1', '00000000-0000-0000-0000-0000000e1101', 'Cartão', 5, 15);

-- pessoa 1: conta corrente parada desde 03/12, poupança em dia, cartão com
-- última compra em 26/11 (o pagamento da fatura em 10/12 não conta) e uma
-- compra futura (parcela) que também não conta
insert into public.transactions (user_id, description, value_cents, type, category, date, account_id, card_id, paid_invoice_month) values
  ('00000000-0000-0000-0000-0000000e1101', 'Mercado',    1000, 'saida', 'Alimentação', '2026-12-03', '00000000-0000-0000-0000-0000000e11a1', null, null),
  ('00000000-0000-0000-0000-0000000e1101', 'Rendimento',  100, 'entrada', 'Outros',    '2026-12-20', '00000000-0000-0000-0000-0000000e11a2', null, null),
  ('00000000-0000-0000-0000-0000000e1101', 'Compra',     2000, 'saida', 'Lazer',       '2026-11-26', null, '00000000-0000-0000-0000-0000000e11c1', null),
  ('00000000-0000-0000-0000-0000000e1101', 'Pagto fatura', 2000, 'saida', 'Outros',    '2026-12-10', null, '00000000-0000-0000-0000-0000000e11c1', '2026-11'),
  ('00000000-0000-0000-0000-0000000e1101', 'Parcela 2/3', 500, 'saida', 'Lazer',       '2027-01-26', null, '00000000-0000-0000-0000-0000000e11c1', null),
  ('00000000-0000-0000-0000-0000000e1102', 'Padaria',     300, 'saida', 'Alimentação', '2026-12-22', '00000000-0000-0000-0000-0000000e11a9', null, null),
  ('00000000-0000-0000-0000-0000000e1103', 'Antigo',      300, 'saida', 'Alimentação', '2026-10-01', '00000000-0000-0000-0000-0000000e11a8', null, null);

insert into public.push_tokens (user_id, token) values
  ('00000000-0000-0000-0000-0000000e1101', '{"endpoint":"https://web.push.apple.com/ficticio-1"}'),
  ('00000000-0000-0000-0000-0000000e1102', '{"endpoint":"https://web.push.apple.com/ficticio-2"}');

do $$
declare
  u uuid := '00000000-0000-0000-0000-0000000e1101';
  b text;
begin
  -- 24/12: conta (21 dias) e cartão (28 dias) atrasados; pessoa 2 em dia; pessoa 3 sem aparelho
  if public.queue_stale_statement_reminders('2026-12-24') <> 1 then raise exception 'FALHA: aviso ausente ou para quem não devia'; end if;
  select body into b from public.push_outbox where user_id = u and dedupe_key = 'extrato-2026-52';
  if b is distinct from '1 conta e 1 cartão sem lançamento novo há mais de 7 dias. Importe os extratos para manter os números em dia.' then
    raise exception 'FALHA: texto %', b;
  end if;
  if (select title from public.push_outbox where user_id = u and dedupe_key = 'extrato-2026-52') is distinct from 'Extratos atrasados' then
    raise exception 'FALHA: título';
  end if;
  -- mesma semana: não repete
  if public.queue_stale_statement_reminders('2026-12-26') <> 0 then raise exception 'FALHA: repetiu na mesma semana'; end if;
  -- semana seguinte: avisa de novo
  if public.queue_stale_statement_reminders('2026-12-28') <> 1 then raise exception 'FALHA: não avisou na semana seguinte'; end if;
  -- em 10/12 a conta tem exatamente 7 dias (em dia) e o cartão, 14 (atrasado)
  if public.queue_stale_statement_reminders('2026-12-10') <> 1 then raise exception 'FALHA: aviso de 10/12'; end if;
  if (select body from public.push_outbox where user_id = u and dedupe_key = 'extrato-2026-50')
     is distinct from '1 cartão sem lançamento novo há mais de 7 dias. Importe os extratos para manter os números em dia.' then
    raise exception 'FALHA: 7 dias contou como atraso';
  end if;
  if exists (select 1 from public.push_outbox where user_id <> u) then raise exception 'FALHA: avisou outra pessoa'; end if;
end $$;

-- ninguém da API chama a montagem do aviso
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000e1101', true) \g /dev/null
do $$ begin
  perform public.queue_stale_statement_reminders();
  raise exception 'FALHA: usuário chamou a montagem do aviso';
exception when insufficient_privilege then null;
end $$;
reset role;

rollback;
\echo 'rls_lembrete_extrato: ok'
