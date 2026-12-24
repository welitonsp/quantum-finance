-- SMS do cartão, segunda parte: a linha da fatura toma o lugar da compra do SMS.
--
-- A compra colada do SMS é um lançamento manual do cartão com fit_id 'sms:...'.
-- Quando entram linhas de fatura (pdf, csv ou ofx) no mesmo cartão, a compra
-- correspondente é excluída (exclusão reversível) na mesma transação do banco:
-- não existe instante em que as duas contam, nem depende da versão do app aberta.
--
-- Par: mesmo cartão, mesmo valor e mesma loja com até 6 dias de diferença, ou
-- loja com outro nome com até 1 dia. Cada linha substitui no máximo uma compra.
-- Regras iguais às de src/lib/cardSms.ts. Mudou um lado, mude o outro.
-- Sem compra de SMS no cartão, nada acontece.

create or replace function public.card_sms_same_store(a text, b text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case
    when x = y then x <> ''
    else least(length(x), length(y)) >= 8 and (starts_with(x, y) or starts_with(y, x))
  end
  from (select regexp_replace(lower(coalesce(a, '')), '[^a-z0-9]+', '', 'g') as x,
               regexp_replace(lower(coalesce(b, '')), '[^a-z0-9]+', '', 'g') as y) n
$$;

create or replace function public.tx_invoice_replaces_sms()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  r          record;
  v_sms      uuid[] := '{}';
  v_lines    uuid[] := '{}';
  v_origin   text := current_setting('app.tx_origin', true);
  c_generic  constant text[] := array['Diversos', 'Outros', 'Importado'];
begin
  for r in
    select s.id as sms_id, l.id as line_id, s.category, s.notes, s.receipt_path, s.tags
      from novas l
      join public.transactions s
        on s.user_id = l.user_id and s.card_id = l.card_id
       and s.fit_id like 'sms:%' and s.deleted_at is null
       and s.type = 'saida' and s.value_cents = l.value_cents
     cross join lateral (select public.card_sms_same_store(s.description, l.description) as named,
                                abs(s.date - l.date) as days) m
     where l.source in ('pdf', 'csv', 'ofx')
       and l.type = 'saida' and l.deleted_at is null
       and l.paid_invoice_month is null and l.installment_count is null
       and btrim(l.description) !~ ' \d{2}/\d{2}$'
       and m.days <= case when m.named then 6 else 1 end
     order by m.named desc, m.days, s.date, s.fit_id, l.id
  loop
    continue when r.sms_id = any (v_sms) or r.line_id = any (v_lines);
    v_sms   := v_sms || r.sms_id;
    v_lines := v_lines || r.line_id;
    perform set_config('app.tx_origin', 'reconcile', true);
    update public.transactions set deleted_at = now() where id = r.sms_id;
    -- O que a pessoa já tinha ajustado na compra passa para a linha da fatura.
    update public.transactions l
       set category     = case when l.category = any (c_generic) then r.category else l.category end,
           notes        = coalesce(l.notes, r.notes),
           receipt_path = coalesce(l.receipt_path, r.receipt_path),
           tags         = case when cardinality(l.tags) = 0 then r.tags else l.tags end
     where l.id = r.line_id
       and ((l.category = any (c_generic) and r.category <> l.category)
         or (l.notes is null and r.notes is not null)
         or (l.receipt_path is null and r.receipt_path is not null)
         or (cardinality(l.tags) = 0 and cardinality(r.tags) > 0));
  end loop;
  perform set_config('app.tx_origin', coalesce(v_origin, ''), true);
  return null;
end;
$$;

revoke all on function public.tx_invoice_replaces_sms() from public, anon, authenticated;
revoke all on function public.card_sms_same_store(text, text) from public, anon;
grant execute on function public.card_sms_same_store(text, text) to authenticated;

create trigger transactions_invoice_replaces_sms
  after insert on public.transactions
  referencing new table as novas
  for each statement execute function public.tx_invoice_replaces_sms();
