-- =============================================================================
-- Quantum Finance — Contas a pagar: situação de cada conta (23/12/2026)
--
-- * recurring_tasks.auto_post: true (padrão, comportamento de antes) lança
--   sozinha no vencimento, como débito automático. false: a conta só vira
--   lançamento quando o dono confirma o pagamento; vencida sem confirmação,
--   fica atrasada. Conta avulsa é a que tem início e fim no mesmo dia.
-- * my_bills(): contas e faturas do usuário com a situação já calculada. A tela
--   e o lembrete usam a MESMA função, então nunca discordam.
-- * pay_bill(): confirma o pagamento. Cria o lançamento ou aponta para um que
--   já existe (extrato importado), sem duplicar. undo_bill_payment() desfaz.
-- * run_due_recurring_tasks: mesmo corpo da 20261220020000, ignorando as contas
--   que esperam confirmação.
--
-- Fatura vencida sem pagamento ligado fica "a_conferir", nunca "atrasada":
-- muita gente paga a fatura fora do app (mesma cautela de cardProjection.ts).
-- Só acrescenta: nenhuma linha existente muda. Aplicar antes do cliente.
-- =============================================================================
begin;

alter table public.recurring_tasks
  add column auto_post boolean not null default true,
  add constraint recurring_tasks_manual_shape
    check (auto_post or (type = 'saida' and card_id is null and start_date is not null));

alter table public.recurring_execution_links
  drop constraint recurring_execution_links_origin_check,
  add constraint recurring_execution_links_origin_check
    check (origin in ('scheduler', 'legacy_confirmation', 'atomic_confirmation', 'bill_payment', 'bill_link'));

-- Crédito que abate a fatura: igual a isExplicitCardCreditLine (cardProjection.ts).
create or replace function public.card_credit_line(p_description text)
returns boolean language sql immutable set search_path = '' as $$
  with d as (
    select translate(upper(coalesce(p_description, '')), 'ÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'AAAAEEIOOOUUC') as t
  )
  select t ~ '\m(ESTORNO|CASHBACK|REEMBOLSO|DEVOLUCAO)\M'
     and t !~ '\m(PAG|PAGTO|PGTO|PAGAMENTO|PAGAMENTOS|FATURA|DEB(ITO)?\s+AUT(OMATICO)?|PAYMENTS?)\M'
    from d;
$$;
revoke all on function public.card_credit_line(text) from public, anon, authenticated;

create or replace function public.bills_of(p_user uuid, p_today date)
returns table (
  kind text, ref_id uuid, month text, description text, category text,
  amount_cents bigint, due_date date, status text, paid_on date,
  transaction_id uuid, auto_post boolean, frequency text, account_id uuid,
  can_undo boolean, partial boolean
)
language sql stable set search_path = '' as $$
  with occurrence as (
    select r.*, to_char(m.month, 'YYYY-MM') as ym,
           public.recurring_period_due(r.due_day, r.business_day_rule, m.month::date, r.start_date, r.end_date) as due
      from public.recurring_tasks r
     cross join lateral generate_series(
       date_trunc('month', case when r.auto_post then p_today
                                else greatest(r.start_date, p_today - 365) end::timestamp),
       date_trunc('month', (p_today + 35)::timestamp), interval '1 month') as m(month)
     where r.user_id = p_user and r.type = 'saida' and r.card_id is null
       and (r.frequency = 'mensal' or r.due_month = extract(month from m.month))
  ), conta as (
    select o.*, l.origin as link_origin, l.value_cents as paid_cents, t.id as tx_id, t.date as tx_date
      from occurrence o
      left join public.recurring_execution_links l
        on l.user_id = o.user_id and l.origin_task_id = o.id and l.occurrence_month = o.ym
      left join public.transactions t
        on t.id = l.transaction_id and t.user_id = l.user_id and t.deleted_at is null
     where o.due is not null
  ), janela as (
    select c.*, to_char(date_trunc('month', p_today) + (s || ' month')::interval, 'YYYY-MM') as comp,
           public.card_invoice_competencia(p_today, c.closing_day) as aberta
      from public.credit_cards c cross join generate_series(-2, 0) as s
     where c.user_id = p_user and c.active
  ), fatura as (
    select j.id, j.name, j.comp, j.comp = j.aberta as is_open, v.charges, v.credits, v.payments, v.paid_on,
           (d.first_day + (least(j.due_day, extract(day from d.first_day + interval '1 month - 1 day')::int) - 1)) as due
      from janela j
     cross join lateral (
       select ((j.comp || '-01')::date
               + (case when j.due_day > j.closing_day then interval '1 month' else interval '2 months' end))::date as first_day
     ) d
     cross join lateral (
       select coalesce(sum(t.value_cents) filter (where t.type = 'saida' and t.paid_invoice_month is null), 0)::bigint as charges,
              coalesce(sum(t.value_cents) filter (where t.type = 'entrada' and t.paid_invoice_month is null
                                                    and public.card_credit_line(t.description)), 0)::bigint as credits,
              coalesce(sum(t.value_cents) filter (where t.paid_invoice_month is not null and t.date <= p_today), 0)::bigint as payments,
              max(t.date) filter (where t.paid_invoice_month is not null and t.date <= p_today) as paid_on
         from public.transactions t
        where t.user_id = p_user and t.card_id = j.id and t.deleted_at is null
          and coalesce(t.paid_invoice_month, public.card_invoice_competencia(t.date, j.closing_day)) = j.comp
     ) v
     where j.comp <= j.aberta
       and j.comp >= to_char((j.aberta || '-01')::date - interval '1 month', 'YYYY-MM')
  )
  select 'conta', id, ym, description, category,
         case when tx_id is not null then paid_cents else value_cents end, due,
         case when tx_id is not null then 'paga'
              when not auto_post and due < p_today then 'atrasada'
              else 'a_vencer' end,
         tx_date, tx_id, auto_post,
         case when start_date = end_date then 'unica' else frequency end,
         account_id, tx_id is not null and link_origin in ('bill_payment', 'bill_link'), false
    from conta
   where case
     when tx_id is not null then greatest(due, tx_date) >= date_trunc('month', p_today)::date
     -- lançada pelo agendador e apagada pelo dono: não volta a aparecer
     when auto_post then active and due <= p_today + 35 and (last_executed_month is null or last_executed_month < ym)
     else active and due <= p_today + 35 end
  union all
  select 'cartao', id, comp, name, null,
         case when charges - credits - payments > 0 then charges - credits - payments else payments end, due,
         case when charges - credits - payments <= 0 then 'paga'
              when due < p_today then 'a_conferir'
              else 'a_vencer' end,
         case when charges - credits - payments <= 0 then paid_on end,
         null, null, 'mensal', null, false, is_open
    from fatura
   where (charges - credits - payments > 0 and due <= p_today + 35)
      or (payments > 0 and charges - credits - payments <= 0 and greatest(due, paid_on) >= date_trunc('month', p_today)::date);
$$;
revoke all on function public.bills_of(uuid, date) from public, anon, authenticated;

create or replace function public.my_bills()
returns setof jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  return query
    select to_jsonb(b) from public.bills_of(auth.uid(), (now() at time zone 'America/Sao_Paulo')::date) b
     order by b.due_date, b.description;
end;
$$;
revoke all on function public.my_bills() from public, anon;
grant execute on function public.my_bills() to authenticated;

create or replace function public.pay_bill(
  p_task_id uuid, p_month text, p_value_cents bigint, p_paid_on date,
  p_account_id uuid default null, p_transaction_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_task  public.recurring_tasks%rowtype;
  v_link  public.recurring_execution_links%rowtype;
  v_tx    public.transactions%rowtype;
  v_due   date;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$'
     or p_value_cents is null or p_value_cents <= 0
     or p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 400 then
    raise exception 'dados do pagamento inválidos' using errcode = '22023';
  end if;

  select * into v_task from public.recurring_tasks where id = p_task_id and user_id = v_uid for update;
  if not found then raise exception 'conta não encontrada' using errcode = 'P0002'; end if;
  v_due := public.recurring_period_due(v_task.due_day, v_task.business_day_rule, (p_month || '-01')::date, v_task.start_date, v_task.end_date);
  if v_task.auto_post or v_due is null or v_due > v_today + 35
     or (v_task.frequency = 'anual' and v_task.due_month <> substring(p_month from 6 for 2)::int) then
    raise exception 'esta conta não aceita confirmação neste mês' using errcode = '22023';
  end if;

  select * into v_link from public.recurring_execution_links
   where user_id = v_uid and origin_task_id = p_task_id and occurrence_month = p_month;
  if found then
    if exists (select 1 from public.transactions where id = v_link.transaction_id and user_id = v_uid and deleted_at is null) then
      -- toque repetido: devolve o mesmo pagamento
      if v_link.value_cents = p_value_cents and (p_transaction_id is null or p_transaction_id = v_link.transaction_id) then
        return v_link.transaction_id;
      end if;
      raise exception 'conta já paga neste mês' using errcode = '23505';
    end if;
    -- o lançamento foi apagado: a conta voltou a ficar em aberto
    delete from public.recurring_execution_links
     where user_id = v_uid and origin_task_id = p_task_id and occurrence_month = p_month;
  end if;

  if p_transaction_id is not null then
    select * into v_tx from public.transactions
     where id = p_transaction_id and user_id = v_uid and deleted_at is null for update;
    if not found then raise exception 'lançamento não encontrado' using errcode = 'P0002'; end if;
    if v_tx.type <> 'saida' or v_tx.value_cents <> p_value_cents or v_tx.paid_invoice_month is not null then
      raise exception 'lançamento incompatível com a conta' using errcode = '22023';
    end if;
    if exists (select 1 from public.recurring_execution_links where origin_transaction_id = v_tx.id) then
      raise exception 'lançamento já ligado a outra conta' using errcode = '23505';
    end if;
  else
    insert into public.transactions (user_id, description, value_cents, type, category, date, is_recurring, account_id)
    values (v_uid, v_task.description, p_value_cents, 'saida', v_task.category, p_paid_on,
            v_task.start_date is distinct from v_task.end_date, p_account_id)
    returning * into v_tx;
  end if;

  insert into public.recurring_execution_links
    (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type,
     description_snapshot, category_snapshot, account_origin_id, card_origin_id, origin)
  values (v_uid, v_task.id, v_task.id, p_month, v_tx.id, v_tx.id, v_tx.value_cents, 'saida',
          v_tx.description, v_tx.category, v_tx.account_id, v_tx.card_id,
          case when p_transaction_id is null then 'bill_payment' else 'bill_link' end);
  update public.recurring_tasks set last_executed_month = p_month
   where id = v_task.id and (last_executed_month is null or last_executed_month < p_month);
  return v_tx.id;
end;
$$;
revoke all on function public.pay_bill(uuid, text, bigint, date, uuid, uuid) from public, anon;
grant execute on function public.pay_bill(uuid, text, bigint, date, uuid, uuid) to authenticated;

-- Desfaz: o lançamento criado por pay_bill vai para os apagados (com histórico);
-- o que já existia só é desligado da conta.
create or replace function public.undo_bill_payment(p_task_id uuid, p_month text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid := auth.uid();
  v_link public.recurring_execution_links%rowtype;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  perform 1 from public.recurring_tasks where id = p_task_id and user_id = v_uid for update;
  if not found then raise exception 'conta não encontrada' using errcode = 'P0002'; end if;
  delete from public.recurring_execution_links
   where user_id = v_uid and origin_task_id = p_task_id and occurrence_month = p_month
     and origin in ('bill_payment', 'bill_link')
  returning * into v_link;
  if not found then raise exception 'pagamento não encontrado' using errcode = 'P0002'; end if;
  if v_link.origin = 'bill_payment' then
    update public.transactions set deleted_at = now()
     where id = v_link.transaction_id and user_id = v_uid and deleted_at is null;
  end if;
  update public.recurring_tasks set last_executed_month = (
    select max(occurrence_month) from public.recurring_execution_links
     where user_id = v_uid and origin_task_id = p_task_id)
   where id = p_task_id;
end;
$$;
revoke all on function public.undo_bill_payment(uuid, text) from public, anon;
grant execute on function public.undo_bill_payment(uuid, text) to authenticated;

create or replace function public.run_due_recurring_tasks(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_month       text := to_char(p_today, 'YYYY-MM');
  v_month_start date := date_trunc('month', p_today)::date;
  v_task        record;
  v_due         date;
  v_count       int := 0;
  v_tx          uuid;
begin
  for v_task in
    select id from public.recurring_tasks
     where active and auto_post
       and (last_executed_month is null or last_executed_month < v_month)
       and public.recurring_period_due(due_day, business_day_rule, v_month_start, start_date, end_date) <= p_today
       and (frequency = 'mensal' or (frequency = 'anual' and due_month = extract(month from p_today)))
  loop
    begin
      -- relê com trava: duas execuções simultâneas não lançam em dobro
      select * into v_task from public.recurring_tasks
       where id = v_task.id and active and auto_post
         and (last_executed_month is null or last_executed_month < v_month)
       for update skip locked;
      if not found then
        continue;
      end if;
      v_due := public.recurring_period_due(v_task.due_day, v_task.business_day_rule, v_month_start, v_task.start_date, v_task.end_date);
      -- Revalidar as condições após obter a trava (edição concorrente da tarefa).
      if v_due is null or v_due > p_today or (v_task.frequency = 'anual' and v_task.due_month <> extract(month from p_today)) then
        continue;
      end if;
      if exists (
        select 1 from public.recurring_execution_links
        where user_id = v_task.user_id and origin_task_id = v_task.id and occurrence_month = v_month
      ) then
        continue;
      end if;

      perform set_config('app.tx_origin', 'system', true);
      insert into public.transactions (user_id, description, value_cents, type, category, date, is_recurring, account_id, card_id)
      values (v_task.user_id, v_task.description, v_task.value_cents, v_task.type, v_task.category, v_due, true, v_task.account_id, v_task.card_id)
      returning id into v_tx;
      insert into public.recurring_execution_links
        (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, account_origin_id, card_origin_id, origin)
      values (v_task.user_id, v_task.id, v_task.id, v_month, v_tx, v_tx, v_task.value_cents, v_task.type, v_task.description, v_task.category, v_task.account_id, v_task.card_id, 'scheduler');
      update public.recurring_tasks set last_executed_month = v_month where id = v_task.id;
      perform set_config('app.tx_origin', '', true);
      v_count := v_count + 1;
    exception when others then
      -- uma tarefa com problema não impede as outras; nada do usuário vai para o log
      perform set_config('app.tx_origin', '', true);
      raise warning 'recorrente não lançada (sqlstate %)', sqlstate;
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.run_due_recurring_tasks(date) from public, anon, authenticated;

commit;
