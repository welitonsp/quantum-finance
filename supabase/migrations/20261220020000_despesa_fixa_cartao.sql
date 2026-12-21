-- =============================================================================
-- Quantum Finance — despesa fixa no cartão
-- Pedido do dono (19/12/2026): separar conta e cartão. Uma despesa fixa (ex.:
-- Netflix) pode sair do cartão; o lançamento automático entra no cartão, na
-- fatura da data, e não mexe no saldo da conta (cash_position já ignora compra
-- de cartão).
--
-- * recurring_tasks.card_id: cartão de onde a despesa fixa sai. FK composta com
--   user_id (só cartão do próprio dono); apagar o cartão zera o campo. Conta e
--   cartão não convivem; cartão só para saída.
-- * recurring_execution_links.card_origin_id: o cartão no momento do
--   lançamento, para conferir a competência já executada.
-- * mark_recurring_executed, execute_recurring_occurrence e
--   run_due_recurring_tasks: mesmo corpo da 20261219023000, levando o cartão.
--   execute_recurring_occurrence ganha uma versão com p_expected_card_id no
--   fim; a de 7 argumentos vira atalho para "sem cartão" e continua valendo.
--
-- Só acrescenta: nenhuma linha muda; despesas sem cartão seguem iguais.
-- =============================================================================
begin;

alter table public.recurring_tasks
  add column if not exists card_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'recurring_tasks_card_fk') then
    alter table public.recurring_tasks
      add constraint recurring_tasks_card_fk
      foreign key (card_id, user_id) references public.credit_cards (id, user_id)
      on delete set null (card_id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'recurring_tasks_account_or_card') then
    alter table public.recurring_tasks
      add constraint recurring_tasks_account_or_card
      check (card_id is null or (account_id is null and type = 'saida'));
  end if;
end $$;

create index if not exists recurring_tasks_card_idx
  on public.recurring_tasks (card_id) where card_id is not null;

alter table public.recurring_execution_links
  add column if not exists card_origin_id uuid;

-- Compatibilidade: fluxo antigo confirma explicitamente um lançamento já criado.
-- A operação de vínculo + marcador é atômica, mas o INSERT anterior do Agente
-- permanece em outra transação. Não confundir com criação atômica de um toque.
create or replace function public.mark_recurring_executed(
  p_task_id uuid, p_transaction_id uuid, p_month text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_task public.recurring_tasks%rowtype;
  v_tx public.transactions%rowtype;
  v_link public.recurring_execution_links%rowtype;
begin
  if v_uid is null then
    raise exception 'login necessário' using errcode = 'QF401';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$'
     or p_month < to_char(v_today - interval '1 month', 'YYYY-MM')
     or p_month > to_char(v_today + interval '1 month', 'YYYY-MM') then
    raise exception 'mês inválido' using errcode = '22023';
  end if;
  select * into v_task from public.recurring_tasks where id = p_task_id and user_id = v_uid for update;
  if not found then raise exception 'recorrente não encontrada' using errcode = 'P0002'; end if;
  select * into v_tx from public.transactions where id = p_transaction_id and user_id = v_uid and deleted_at is null for update;
  if not found then raise exception 'transação não encontrada' using errcode = 'P0002'; end if;

  select * into v_link from public.recurring_execution_links
   where user_id = v_uid and origin_task_id = p_task_id and occurrence_month = p_month;
  if found then
    if v_link.transaction_id = p_transaction_id then return; end if;
    raise exception 'competência já vinculada' using errcode = '23505';
  end if;
  if v_task.last_executed_month is not null and v_task.last_executed_month >= p_month then
    raise exception 'competência já executada; origem não verificável' using errcode = '23505';
  end if;
  if not v_task.active or (v_task.frequency = 'anual' and v_task.due_month <> substring(p_month from 6 for 2)::int)
     or public.recurring_period_due(v_task.due_day, v_task.business_day_rule, (p_month || '-01')::date, v_task.start_date, v_task.end_date) is null
     or v_tx.date < v_task.start_date or v_tx.date > v_task.end_date
     or v_tx.type <> v_task.type or v_tx.value_cents <> v_task.value_cents
     or v_tx.category <> v_task.category or v_tx.description <> v_task.description
     or (v_tx.account_id is not null and v_tx.account_id is distinct from v_task.account_id)
     or v_tx.card_id is distinct from v_task.card_id or v_tx.paid_invoice_month is not null
     or v_tx.installment_group_id is not null or v_tx.from_account_id is not null or v_tx.to_account_id is not null then
    raise exception 'lançamento incompatível com a recorrência' using errcode = '22023';
  end if;
  -- A seleção da transação é explícita pelo chamador, nunca por heurística.
  -- Conta nula é mantida por compatibilidade com o fluxo antigo do Agente.
  insert into public.recurring_execution_links
    (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, account_origin_id, card_origin_id, origin)
  values (v_uid, p_task_id, p_task_id, p_month, p_transaction_id, p_transaction_id, v_tx.value_cents, v_tx.type, v_tx.description, v_tx.category, v_tx.account_id, v_tx.card_id, 'legacy_confirmation');
  perform set_config('app.tx_origin', 'ai', true);
  update public.transactions set is_recurring = true where id = p_transaction_id and user_id = v_uid and not is_recurring;
  perform set_config('app.tx_origin', '', true);
  update public.recurring_tasks set last_executed_month = p_month where id = p_task_id and user_id = v_uid;
end;
$$;
revoke all on function public.mark_recurring_executed(uuid, uuid, text) from public, anon;
grant execute on function public.mark_recurring_executed(uuid, uuid, text) to authenticated;

-- Versão com o cartão esperado (8 argumentos). A de 7 argumentos continua,
-- como atalho para "sem cartão", logo abaixo.
create or replace function public.execute_recurring_occurrence(
  p_task_id uuid, p_month text, p_expected_value_cents bigint,
  p_expected_type text, p_expected_description text, p_expected_category text,
  p_expected_account_id uuid, p_expected_card_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_task public.recurring_tasks%rowtype;
  v_link public.recurring_execution_links%rowtype;
  v_tx uuid;
  v_due date;
begin
  if v_uid is null then raise exception 'login necessário' using errcode = 'QF401'; end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_month is null or p_month !~ '^\d{4}-(0[1-9]|1[0-2])$'
     or p_month < to_char(v_today - interval '1 month', 'YYYY-MM')
     or p_month > to_char(v_today + interval '1 month', 'YYYY-MM') then
    raise exception 'mês inválido' using errcode = '22023';
  end if;
  select * into v_task from public.recurring_tasks where id = p_task_id and user_id = v_uid for update;
  if not found then raise exception 'recorrente não encontrada' using errcode = 'P0002'; end if;

  select * into v_link from public.recurring_execution_links
   where user_id = v_uid and origin_task_id = p_task_id and occurrence_month = p_month;
  if found then
    -- Uma competência consumida não pode ser recriada, nem após soft/hard delete.
    if v_link.value_cents is distinct from p_expected_value_cents or v_link.flow_type is distinct from p_expected_type
       or v_link.description_snapshot is distinct from p_expected_description
       or v_link.category_snapshot is distinct from p_expected_category
       or v_link.account_origin_id is distinct from p_expected_account_id
       or v_link.card_origin_id is distinct from p_expected_card_id
       or v_link.transaction_id is null
       or not exists (select 1 from public.transactions where id = v_link.transaction_id and user_id = v_uid and deleted_at is null) then
      raise exception 'competência já executada; confira o lançamento original' using errcode = '23505';
    end if;
    return v_link.transaction_id;
  end if;

  if v_task.last_executed_month is not null and v_task.last_executed_month >= p_month then
    raise exception 'competência já executada; origem não verificável' using errcode = '23505';
  end if;
  if not v_task.active or (v_task.frequency = 'anual' and v_task.due_month <> substring(p_month from 6 for 2)::int)
     or v_task.value_cents is distinct from p_expected_value_cents
     or v_task.type is distinct from p_expected_type
     or v_task.description is distinct from p_expected_description
     or v_task.category is distinct from p_expected_category
     or v_task.account_id is distinct from p_expected_account_id
     or v_task.card_id is distinct from p_expected_card_id then
    raise exception 'recorrente mudou; confirme novamente' using errcode = '22023';
  end if;
  v_due := public.recurring_period_due(v_task.due_day, v_task.business_day_rule, (p_month || '-01')::date, v_task.start_date, v_task.end_date);
  if v_due is null or v_today < v_task.start_date or v_today > v_task.end_date or v_due > v_today + 7 then
    raise exception 'vencimento fora da janela de confirmação' using errcode = '22023';
  end if;
  perform set_config('app.tx_origin', 'ai', true);
  insert into public.transactions (user_id, description, value_cents, type, category, date, is_recurring, account_id, card_id)
  values (v_uid, v_task.description, v_task.value_cents, v_task.type, v_task.category, v_today, true, v_task.account_id, v_task.card_id)
  returning id into v_tx;
  insert into public.recurring_execution_links
    (user_id, origin_task_id, task_id, occurrence_month, origin_transaction_id, transaction_id, value_cents, flow_type, description_snapshot, category_snapshot, account_origin_id, card_origin_id, origin)
  values (v_uid, v_task.id, v_task.id, p_month, v_tx, v_tx, v_task.value_cents, v_task.type, v_task.description, v_task.category, v_task.account_id, v_task.card_id, 'atomic_confirmation');
  update public.recurring_tasks set last_executed_month = p_month where id = v_task.id and user_id = v_uid;
  perform set_config('app.tx_origin', '', true);
  return v_tx;
end;
$$;
revoke all on function public.execute_recurring_occurrence(uuid, text, bigint, text, text, text, uuid, uuid) from public, anon;
grant execute on function public.execute_recurring_occurrence(uuid, text, bigint, text, text, text, uuid, uuid) to authenticated;

-- Chamadas antigas (7 argumentos): despesa fixa sem cartão.
create or replace function public.execute_recurring_occurrence(
  p_task_id uuid, p_month text, p_expected_value_cents bigint,
  p_expected_type text, p_expected_description text, p_expected_category text,
  p_expected_account_id uuid
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select public.execute_recurring_occurrence(p_task_id, p_month, p_expected_value_cents,
    p_expected_type, p_expected_description, p_expected_category, p_expected_account_id, null::uuid);
$$;
revoke all on function public.execute_recurring_occurrence(uuid, text, bigint, text, text, text, uuid) from public, anon;
grant execute on function public.execute_recurring_occurrence(uuid, text, bigint, text, text, text, uuid) to authenticated;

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
     where active
       and (last_executed_month is null or last_executed_month < v_month)
       and public.recurring_period_due(due_day, business_day_rule, v_month_start, start_date, end_date) <= p_today
       and (frequency = 'mensal' or (frequency = 'anual' and due_month = extract(month from p_today)))
  loop
    begin
      -- relê com trava: duas execuções simultâneas não lançam em dobro
      select * into v_task from public.recurring_tasks
       where id = v_task.id and active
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
