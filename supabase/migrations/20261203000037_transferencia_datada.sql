-- =============================================================================
-- Quantum Finance — transferência datada e estornável
--
-- Problema: create_transfer (e a ação do assistente register_transfer) mexia
-- em accounts.balance_cents na hora, qualquer que fosse a data. Agendar hoje
-- uma transferência para o dia 20 já mudava o saldo de hoje; uma transferência
-- com data anterior à abertura da conta entrava duas vezes depois de um ajuste
-- de extrato; e transferência não podia ser excluída nem corrigida (só com
-- outra ao contrário).
--
-- Agora:
--   1. balance_cents volta a ser só o saldo de abertura em opening_date. As
--      transferências com data depois da abertura saem dele (uma vez, aqui).
--      As de data igual ou anterior à abertura já fazem parte do saldo de
--      abertura e ficam como estão.
--   2. cash_position soma a transferência pela data, como entradas e saídas:
--      sai da origem e entra no destino quando a data chega.
--   3. create_transfer e execute_agent_action deixam de mexer no saldo.
--   4. O dono pode excluir (deleted_at), restaurar ou corrigir valor, data e
--      descrição de uma transferência. Tipo, contas, cartão e parcelas da
--      transferência continuam travados (trigger tx_guard_transfer).
--
-- O saldo de hoje mostrado no app não muda para transferências já feitas com
-- data até hoje; só as de data futura passam a contar no dia certo.
-- Sem DROP de dados.
-- =============================================================================

-- 1. Saldo de abertura sem as transferências datadas depois da abertura ------
select set_config('app.tx_origin', 'system', true);

update public.accounts a
   set balance_cents = a.balance_cents - m.net_cents
  from (
    select x.account_id, sum(x.cents)::bigint as net_cents
      from (
        select t.to_account_id as account_id, t.value_cents as cents, t.date, t.user_id
          from public.transactions t
         where t.type = 'transferencia' and t.deleted_at is null and t.to_account_id is not null
        union all
        select t.from_account_id, -t.value_cents, t.date, t.user_id
          from public.transactions t
         where t.type = 'transferencia' and t.deleted_at is null and t.from_account_id is not null
      ) x
      join public.accounts acc on acc.id = x.account_id and acc.user_id = x.user_id
     where x.date > acc.opening_date
     group by x.account_id
  ) m
 where a.id = m.account_id
   and m.net_cents <> 0;

select set_config('app.tx_origin', '', true);

-- 2. Saldo por conta com transferências pela data ------------------------------
create or replace function public.cash_position(
  p_today date default (now() at time zone 'America/Sao_Paulo')::date
)
returns table (account_id uuid, balance_cents bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select a.id,
         (a.balance_cents + coalesce((
            select sum(case
                     when t.type = 'entrada' and t.account_id = a.id then t.value_cents
                     when t.type = 'saida' and t.account_id = a.id
                          and (t.card_id is null or t.paid_invoice_month is not null)
                       then -t.value_cents
                     when t.type = 'transferencia' and t.to_account_id = a.id then t.value_cents
                     when t.type = 'transferencia' and t.from_account_id = a.id then -t.value_cents
                     else 0
                   end)
              from public.transactions t
             where t.user_id = a.user_id
               and t.deleted_at is null
               and t.date > a.opening_date
               and t.date <= p_today
               and (t.account_id = a.id or t.to_account_id = a.id or t.from_account_id = a.id)
          ), 0))::bigint
    from public.accounts a
   where a.user_id = auth.uid()
  union all
  select null::uuid,
         coalesce(sum(case
            when t.type = 'entrada' then t.value_cents
            when t.type = 'saida' and (t.card_id is null or t.paid_invoice_month is not null)
              then -t.value_cents
            else 0
          end), 0)::bigint
    from public.transactions t
   where t.user_id = auth.uid()
     and t.account_id is null
     and t.deleted_at is null
     and t.date <= p_today;
$$;

revoke all on function public.cash_position(date) from public, anon;
grant execute on function public.cash_position(date) to authenticated;

-- 3a. create_transfer só grava o lançamento -------------------------------------
create or replace function public.create_transfer(
  p_from_account_id uuid,
  p_to_account_id   uuid,
  p_value_cents     bigint,
  p_date            date,
  p_description     text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_tx_id uuid;
  v_existing_type text;
  v_n     int;
begin
  if v_uid is null then
    raise exception 'login obrigatório' using errcode = '42501';
  end if;
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 128 then
    raise exception 'chave de idempotência inválida' using errcode = '22023';
  end if;
  if p_from_account_id is null or p_to_account_id is null or p_from_account_id = p_to_account_id then
    raise exception 'contas de origem e destino inválidas' using errcode = '22023';
  end if;
  if p_value_cents is null or p_value_cents <= 0 then
    raise exception 'valor deve ser positivo' using errcode = '22023';
  end if;
  if p_date is null then
    raise exception 'data obrigatória' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || p_idempotency_key, 0));

  select id, type into v_tx_id, v_existing_type from public.transactions
   where user_id = v_uid and idempotency_key = p_idempotency_key;
  if v_tx_id is not null then
    if v_existing_type <> 'transferencia' then
      raise exception 'chave de idempotência já usada por outra transação' using errcode = '23505';
    end if;
    return v_tx_id;
  end if;

  select count(*) into v_n from public.accounts
   where id in (p_from_account_id, p_to_account_id) and user_id = v_uid;
  if v_n <> 2 then
    raise exception 'conta não encontrada' using errcode = '42501';
  end if;

  perform set_config('app.tx_origin', 'system', true);

  insert into public.transactions (user_id, description, value_cents, type, category, date,
                                   from_account_id, to_account_id, idempotency_key)
  values (v_uid, coalesce(nullif(btrim(p_description), ''), 'Transferência'), p_value_cents,
          'transferencia', 'Transferência', p_date, p_from_account_id, p_to_account_id, p_idempotency_key)
  returning id into v_tx_id;

  perform set_config('app.tx_origin', '', true);
  return v_tx_id;
end;
$$;

revoke all on function public.create_transfer(uuid, uuid, bigint, date, text, text) from public, anon;
grant execute on function public.create_transfer(uuid, uuid, bigint, date, text, text) to authenticated;

-- 3b. Ação do assistente register_transfer também só grava o lançamento ---------
create or replace function public.execute_agent_action(p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_req       jsonb;
  v_proposal  jsonb;
  v_raw       jsonb;
  v_kind      text;
  v_intent    text;
  v_question  text;
  v_tools     text[] := '{}';
  v_snapshot  text;
  v_sim       jsonb;
  v_key       text;
  v_payload   jsonb;
  v_amount    bigint;
  v_date      date;
  v_desc      text;
  v_category  text;
  v_card      uuid;
  v_from      uuid;
  v_to        uuid;
  v_target    uuid;
  v_n         int;
  v_id        uuid;
  v_decision  uuid;
  v_result    jsonb;
  v_existing  jsonb;
  v_rem       bigint;
  v_paid      int;
  v_inst      int;
  i           int;
begin
  if v_uid is null then
    raise exception 'não autenticado' using errcode = '42501';
  end if;

  -- envelope -----------------------------------------------------------------
  v_req := public.agent_object(p_request, 'Payload');
  perform public.agent_only_keys(v_req,
    array['proposal', 'intent', 'question', 'toolsUsed', 'snapshotRef', 'simulationResult', 'idempotencyKey'], 'Envelope');
  v_proposal := public.agent_object(v_req -> 'proposal', 'proposal');
  perform public.agent_only_keys(v_proposal, array['kind', 'status', 'payload'], 'proposal');

  v_kind := v_proposal ->> 'kind';
  if jsonb_typeof(v_proposal -> 'kind') is distinct from 'string' or v_kind not in
     ('register_purchase', 'register_debt_payment', 'create_budget', 'contribute_to_goal', 'register_income', 'register_transfer') then
    raise exception 'proposal.kind inválido.' using errcode = '22023';
  end if;

  -- gate de confirmação humana
  if jsonb_typeof(v_proposal -> 'status') is distinct from 'string' or v_proposal ->> 'status' <> 'confirmed' then
    raise exception 'Ação só pode ser executada após confirmação humana explícita (status "confirmed").'
      using errcode = 'QF412', detail = 'confirmation_required';
  end if;

  v_raw := public.agent_object(v_proposal -> 'payload', 'proposal.payload');

  -- payload por tipo ------------------------------------------------------------
  if v_kind in ('register_purchase', 'register_income') then
    if v_kind = 'register_purchase' then
      perform public.agent_only_keys(v_raw, array['description', 'amountCents', 'date', 'category', 'installments', 'cardId'], v_kind);
    else
      perform public.agent_only_keys(v_raw, array['description', 'amountCents', 'date', 'category'], v_kind);
    end if;
    v_desc     := public.agent_text(v_raw -> 'description', 'description', 1, 140);
    v_amount   := public.agent_cents(v_raw -> 'amountCents', 'amountCents');
    v_date     := public.agent_ymd(v_raw -> 'date', 'date');
    v_category := case when v_raw ? 'category' then public.agent_text(v_raw -> 'category', 'category', 1, 80) else 'Outros' end;
    v_payload  := jsonb_build_object('description', v_desc, 'amountCents', v_amount,
                                     'date', to_char(v_date, 'YYYY-MM-DD'), 'category', v_category);
    if v_raw ? 'installments' then
      if jsonb_typeof(v_raw -> 'installments') <> 'number'
         or (v_raw ->> 'installments')::numeric <> trunc((v_raw ->> 'installments')::numeric)
         or (v_raw ->> 'installments')::numeric not between 1 and 120 then
        raise exception 'installments deve ser inteiro entre 1 e 120.' using errcode = '22023';
      end if;
      -- decisão de produto: o Agente só registra compra à vista
      if (v_raw ->> 'installments')::int > 1 then
        raise exception 'O assistente registra apenas compras à vista. Para parcelar, use o formulário de compra.'
          using errcode = 'QF412', detail = 'use_installment_form';
      end if;
      v_payload := v_payload || jsonb_build_object('installments', 1);
    end if;
    if v_raw ? 'cardId' then
      v_card := public.agent_uuid(v_raw -> 'cardId', 'cardId');
      v_payload := v_payload || jsonb_build_object('cardId', v_card);
    end if;
  elsif v_kind = 'register_transfer' then
    perform public.agent_only_keys(v_raw, array['fromAccountId', 'toAccountId', 'amountCents', 'date', 'description'], v_kind);
    v_from := public.agent_uuid(v_raw -> 'fromAccountId', 'fromAccountId');
    v_to   := public.agent_uuid(v_raw -> 'toAccountId', 'toAccountId');
    if v_from = v_to then
      raise exception 'fromAccountId e toAccountId devem ser contas diferentes.' using errcode = '22023';
    end if;
    v_amount := public.agent_cents(v_raw -> 'amountCents', 'amountCents');
    v_date   := public.agent_ymd(v_raw -> 'date', 'date');
    v_desc   := case when v_raw ? 'description' then public.agent_text(v_raw -> 'description', 'description', 1, 160) else 'Transferência' end;
    v_payload := jsonb_build_object('fromAccountId', v_from, 'toAccountId', v_to, 'amountCents', v_amount,
                                    'date', to_char(v_date, 'YYYY-MM-DD'), 'description', v_desc);
  elsif v_kind in ('register_debt_payment', 'contribute_to_goal') then
    perform public.agent_only_keys(v_raw,
      array[case when v_kind = 'register_debt_payment' then 'debtId' else 'goalId' end, 'amountCents', 'date'], v_kind);
    v_target := public.agent_uuid(v_raw -> (case when v_kind = 'register_debt_payment' then 'debtId' else 'goalId' end),
                                  case when v_kind = 'register_debt_payment' then 'debtId' else 'goalId' end);
    v_amount := public.agent_cents(v_raw -> 'amountCents', 'amountCents');
    v_date   := public.agent_ymd(v_raw -> 'date', 'date');
    v_payload := jsonb_build_object(case when v_kind = 'register_debt_payment' then 'debtId' else 'goalId' end, v_target,
                                    'amountCents', v_amount, 'date', to_char(v_date, 'YYYY-MM-DD'));
  else -- create_budget
    perform public.agent_only_keys(v_raw, array['category', 'limitCents', 'competencia'], v_kind);
    v_category := public.agent_text(v_raw -> 'category', 'category', 1, 60);
    v_amount   := public.agent_cents(v_raw -> 'limitCents', 'limitCents');
    if jsonb_typeof(v_raw -> 'competencia') is distinct from 'string'
       or (v_raw ->> 'competencia') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
      raise exception 'competencia deve ser YYYY-MM.' using errcode = '22023';
    end if;
    v_payload := jsonb_build_object('category', v_category, 'limitCents', v_amount, 'competencia', v_raw ->> 'competencia');
  end if;

  -- contexto da decisão ---------------------------------------------------------
  v_intent := v_req ->> 'intent';
  if jsonb_typeof(v_req -> 'intent') is distinct from 'string' or v_intent not in
     ('get_balances', 'get_invoice', 'explain_month', 'cashflow_briefing', 'simulate_purchase', 'plan_debt_payment',
      'create_budget_proposal', 'contribute_to_goal_proposal', 'register_income_proposal', 'register_transfer_proposal') then
    raise exception 'intent inválido.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_req -> 'toolsUsed') is distinct from 'array' or jsonb_array_length(v_req -> 'toolsUsed') > 16 then
    raise exception 'toolsUsed deve ser um array com no máximo 16 itens.' using errcode = '22023';
  end if;
  for i in 0 .. jsonb_array_length(v_req -> 'toolsUsed') - 1 loop
    v_tools := v_tools || public.agent_text(v_req -> 'toolsUsed' -> i, format('toolsUsed[%s]', i), 1, 60);
  end loop;
  v_question := public.agent_text(v_req -> 'question', 'question', 1, 2000);
  if v_req ? 'snapshotRef' then
    v_snapshot := public.agent_text(v_req -> 'snapshotRef', 'snapshotRef', 1, 200);
  end if;
  if v_req ? 'simulationResult' then
    v_sim := public.agent_object(v_req -> 'simulationResult', 'simulationResult');
  end if;
  if jsonb_typeof(v_req -> 'idempotencyKey') = 'string'
     and (v_req ->> 'idempotencyKey') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    v_key := lower(v_req ->> 'idempotencyKey');
  end if;

  -- idempotência e limite -------------------------------------------------------
  perform pg_advisory_xact_lock(hashtextextended('agent:' || v_uid::text, 0));
  if v_key is not null then
    select result into v_existing from public.ai_decisions where user_id = v_uid and idempotency_key = v_key;
    if found then
      return v_existing;
    end if;
  end if;
  if (select count(*) from public.ai_decisions
       where user_id = v_uid and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'limite de ações do assistente por hora atingido' using errcode = 'QF429';
  end if;

  perform set_config('app.tx_origin', 'ai', true);

  -- execução --------------------------------------------------------------------
  if v_kind in ('register_purchase', 'register_income') then
    if v_card is not null and not exists (select 1 from public.credit_cards where id = v_card and user_id = v_uid) then
      raise exception 'Cartão não encontrado.' using errcode = 'P0002';
    end if;
    insert into public.transactions (user_id, description, value_cents, type, category, date, card_id)
    values (v_uid, v_desc, v_amount, case when v_kind = 'register_purchase' then 'saida' else 'entrada' end,
            v_category, v_date, v_card)
    returning id into v_id;

  elsif v_kind = 'register_transfer' then
    perform 1 from public.accounts where id in (v_from, v_to) and user_id = v_uid order by id for update;
    get diagnostics v_n = row_count;
    if v_n <> 2 then
      raise exception 'Conta de origem ou destino não encontrada.' using errcode = 'P0002';
    end if;
    insert into public.transactions (user_id, description, value_cents, type, category, date, from_account_id, to_account_id)
    values (v_uid, v_desc, v_amount, 'transferencia', 'Transferência', v_date, v_from, v_to)
    returning id into v_id;

  elsif v_kind = 'contribute_to_goal' then
    update public.goals set current_cents = current_cents + v_amount
     where id = v_target and user_id = v_uid
     returning id into v_id;
    if v_id is null then
      raise exception 'Meta não encontrada.' using errcode = 'P0002';
    end if;

  elsif v_kind = 'register_debt_payment' then
    select remaining_cents, paid_installments, installments into v_rem, v_paid, v_inst
      from public.debts where id = v_target and user_id = v_uid for update;
    if not found then
      raise exception 'Dívida não encontrada.' using errcode = 'P0002';
    end if;
    v_rem  := greatest(0, v_rem - v_amount);
    v_paid := least(v_inst, v_paid + 1);
    update public.debts
       set remaining_cents = v_rem, paid_installments = v_paid, active = not (v_paid >= v_inst or v_rem = 0)
     where id = v_target
     returning id into v_id;

  else -- create_budget
    insert into public.budgets (user_id, category, target_cents, period, month)
    values (v_uid, v_category, v_amount, 'monthly', v_payload ->> 'competencia')
    returning id into v_id;
  end if;

  v_decision := gen_random_uuid();
  v_result := jsonb_build_object('id', v_id, 'decisionId', v_decision);
  insert into public.ai_decisions (id, user_id, intent, question, user_decision, outcome_status, proposed_action,
                                   tools_used, snapshot_ref, simulation_result, idempotency_key, result)
  values (v_decision, v_uid, v_intent, v_question, 'confirmed', 'applied',
          jsonb_build_object('kind', v_kind, 'payload', v_payload),
          v_tools, v_snapshot, v_sim, v_key, v_result);

  perform set_config('app.tx_origin', '', true);
  return v_result;
end;
$$;

revoke all on function public.execute_agent_action(jsonb) from public, anon;
grant execute on function public.execute_agent_action(jsonb) to authenticated;

-- 4. Dono exclui, restaura e corrige a transferência ---------------------------
-- Excluir uma conta zera from/to pela FK (on delete set null): esse UPDATE vem
-- do próprio Postgres e passa porque a conta referenciada já não existe.
create or replace function public.tx_guard_transfer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.type <> 'transferencia' and new.type = 'transferencia' then
    raise exception 'transferência só pela função create_transfer' using errcode = '42501';
  end if;
  if old.type = 'transferencia' then
    if new.type is distinct from old.type
       or (new.from_account_id is distinct from old.from_account_id
           and not (new.from_account_id is null
                    and not exists (select 1 from public.accounts where id = old.from_account_id)))
       or (new.to_account_id is distinct from old.to_account_id
           and not (new.to_account_id is null
                    and not exists (select 1 from public.accounts where id = old.to_account_id)))
       or new.account_id is distinct from old.account_id
       or new.card_id is distinct from old.card_id
       or new.paid_invoice_month is distinct from old.paid_invoice_month
       or new.installment_group_id is distinct from old.installment_group_id then
      raise exception 'na transferência só valor, data, descrição e exclusão podem mudar' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transactions_guard_transfer on public.transactions;
create trigger transactions_guard_transfer
  before update on public.transactions
  for each row execute function public.tx_guard_transfer();

alter policy transactions_owner_update on public.transactions
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
