-- A linha da fatura toma o lugar da compra colada do SMS, uma por uma.
-- Lojas e valores fictícios.
-- Rodar: psql -v ON_ERROR_STOP=1 -f supabase/tests/rls_sms_vira_fatura.sql
\set QUIET on
begin;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000c5b01'), ('00000000-0000-0000-0000-0000000c5b02');
insert into public.credit_cards (id, user_id, name, limit_cents, closing_day, due_day) values
  ('00000000-0000-0000-0000-00000000ca01', '00000000-0000-0000-0000-0000000c5b01', 'Um', 100000, 28, 5),
  ('00000000-0000-0000-0000-00000000ca02', '00000000-0000-0000-0000-0000000c5b01', 'Dois', 100000, 28, 5),
  ('00000000-0000-0000-0000-00000000ca03', '00000000-0000-0000-0000-0000000c5b02', 'Outra pessoa', 100000, 28, 5);

create function pg_temp.vivos() returns text language sql as $$
  select coalesce(string_agg(description || '/' || source, ',' order by description, source, date), '')
    from public.transactions where deleted_at is null
$$;
create function pg_temp.confere(esperado text, caso text) returns void language plpgsql as $$
begin
  if pg_temp.vivos() is distinct from esperado then
    raise exception 'FALHA %: % em vez de %', caso, pg_temp.vivos(), esperado;
  end if;
end $$;
grant execute on function pg_temp.vivos(), pg_temp.confere(text, text) to authenticated;

insert into public.transactions (user_id, card_id, description, value_cents, type, category, date, source, fit_id) values
  ('00000000-0000-0000-0000-0000000c5b02', '00000000-0000-0000-0000-00000000ca03', 'LOJA SOL', 1000, 'saida', 'Outros', '2026-12-10', 'manual', 'sms:alheio');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000c5b01', true),
       set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000c5b01","aal":"aal2"}', true) \g /dev/null

insert into public.transactions (card_id, description, value_cents, type, category, date, source, fit_id, notes) values
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL', 1000, 'saida', 'Lazer', '2026-12-10', 'manual', 'sms:1', 'presente'),
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL', 1000, 'saida', 'Lazer', '2026-12-10', 'manual', 'sms:2', null),
  ('00000000-0000-0000-0000-00000000ca01', 'POSTO LUA', 1000, 'saida', 'Transporte', '2026-12-10', 'manual', 'sms:3', null),
  ('00000000-0000-0000-0000-00000000ca01', 'FEIRA', 700, 'saida', 'Outros', '2026-12-10', 'manual', 'sms:4', null),
  ('00000000-0000-0000-0000-00000000ca02', 'LOJA SOL', 1000, 'saida', 'Outros', '2026-12-10', 'manual', 'sms:5', null),
  ('00000000-0000-0000-0000-00000000ca01', 'A MAO', 1000, 'saida', 'Outros', '2026-12-10', 'manual', null, null);

-- 1) o que não é fatura não mexe em nada
insert into public.transactions (card_id, description, value_cents, type, category, date, source) values
  ('00000000-0000-0000-0000-00000000ca01', 'OUTRA A MAO', 1000, 'saida', 'Outros', '2026-12-10', 'manual');
insert into public.transactions (description, value_cents, type, category, date, source) values
  ('EXTRATO', 1000, 'saida', 'Outros', '2026-12-10', 'ofx');
-- parcela, estorno, pagamento, outro valor e data longe também não
insert into public.transactions (card_id, description, value_cents, type, category, date, source, paid_invoice_month) values
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL 02/03', 1000, 'saida', 'Outros', '2026-12-10', 'pdf', null),
  ('00000000-0000-0000-0000-00000000ca01', 'ESTORNO LOJA SOL', 1000, 'entrada', 'Outros', '2026-12-10', 'pdf', null),
  ('00000000-0000-0000-0000-00000000ca01', 'PAGAMENTO', 1000, 'saida', 'Outros', '2026-12-10', 'ofx', '2026-11'),
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL', 1001, 'saida', 'Outros', '2026-12-10', 'pdf', null),
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL', 1000, 'saida', 'Outros', '2026-12-17', 'pdf', null),
  ('00000000-0000-0000-0000-00000000ca01', 'OUTRO NOME', 700, 'saida', 'Outros', '2026-12-12', 'pdf', null);
do $$ begin
  if (select count(*) from public.transactions where fit_id like 'sms:%' and deleted_at is null) <> 5 then
    raise exception 'FALHA: tirou SMS sem a linha certa da fatura'; end if;
end $$;
update public.transactions set deleted_at = now() where fit_id is null and description <> 'A MAO';

-- 2) cada linha tira uma compra, primeiro a de mesma loja; o ajuste passa para a linha
insert into public.transactions (card_id, description, value_cents, type, category, date, source) values
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA  SOL', 1000, 'saida', 'Diversos', '2026-12-13', 'pdf'),
  ('00000000-0000-0000-0000-00000000ca01', 'PAG*XYZ', 700, 'saida', 'Alimentação', '2026-12-11', 'pdf');
select pg_temp.confere('A MAO/manual,LOJA  SOL/pdf,LOJA SOL/manual,LOJA SOL/manual,PAG*XYZ/pdf,POSTO LUA/manual', 'uma por linha') \g /dev/null
do $$ begin
  if not exists (select 1 from public.transactions where source = 'pdf' and description = 'LOJA  SOL' and category = 'Lazer') then
    raise exception 'FALHA: categoria escolhida se perdeu'; end if;
  if (select category from public.transactions where description = 'PAG*XYZ' and deleted_at is null) <> 'Alimentação' then
    raise exception 'FALHA: trocou categoria que já valia'; end if;
  if (select count(*) from public.transaction_history h join public.transactions t on t.id = h.transaction_id
       where t.fit_id like 'sms:%' and h.action = 'SOFT_DELETE' and h.origin = 'reconcile') <> 2 then
    raise exception 'FALHA: histórico da troca'; end if;
  if coalesce(current_setting('app.tx_origin', true), '') <> '' then raise exception 'FALHA: origem ficou presa'; end if;
end $$;

-- 3) segunda compra igual sai com a segunda linha; o outro cartão fica
insert into public.transactions (card_id, description, value_cents, type, category, date, source) values
  ('00000000-0000-0000-0000-00000000ca01', 'LOJA SOL', 1000, 'saida', 'Diversos', '2026-12-10', 'csv');
select pg_temp.confere('A MAO/manual,LOJA  SOL/pdf,LOJA SOL/csv,LOJA SOL/manual,PAG*XYZ/pdf,POSTO LUA/manual', 'segunda igual') \g /dev/null

reset role;
do $$ begin
  if exists (select 1 from public.transactions where fit_id in ('sms:alheio', 'sms:5') and deleted_at is not null) then
    raise exception 'FALHA: mexeu em outra pessoa ou outro cartão'; end if;
  if public.card_sms_same_store('LOJA', 'LOJA DO SOL') or not public.card_sms_same_store('MERCADO DO SOL', 'Mercado do Sol e Filhos')
     or public.card_sms_same_store('--', '**') then raise exception 'FALHA: nome da loja'; end if;
end $$;
rollback;
