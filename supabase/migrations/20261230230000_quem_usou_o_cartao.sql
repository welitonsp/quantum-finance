-- Quem usou o cartão e como a compra foi paga, do jeito que a fatura informa.
--
-- Só adiciona: 3 colunas opcionais em transactions. Nada é apagado nem reescrito.
--   card_final    final do cartão (físico, virtual ou adicional) da compra.
--   card_holder   nome impresso na fatura para esse final.
--   card_channel  símbolo ao lado da compra: carteira digital, cartão virtual
--                 ou cartão com senha. Nulo = a fatura não traz símbolo.
-- As duas funções abaixo são as mesmas de antes, agora levando essas colunas:
-- a conciliação aceita gravá-las e a divisão copia para as outras partes.
-- Reverter: as colunas podem ficar (nulas não mudam nada).

begin;

alter table public.transactions
  add column if not exists card_final text
    constraint transactions_card_final_ok check (card_final ~ '^[0-9]{4}$'),
  add column if not exists card_holder text
    constraint transactions_card_holder_ok check (char_length(btrim(card_holder)) between 1 and 80),
  add column if not exists card_channel text
    constraint transactions_card_channel_ok check (card_channel in ('carteira_digital', 'virtual', 'cartao_senha'));

create or replace function public.update_transactions_with_origin(
  p_ids    uuid[],
  p_patch  jsonb,
  p_origin text
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_origin text;
  v_count  integer;
  v_bad    text;
begin
  if p_origin is null or p_origin not in ('manual', 'ai', 'reconcile', 'bulk', 'bulk_undo') then
    raise exception 'origem inválida' using errcode = '22023';
  end if;
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;
  if cardinality(p_ids) > 500 then
    raise exception 'lote grande demais (máximo 500)' using errcode = '22023';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'patch vazio' using errcode = '22023';
  end if;
  select k into v_bad from jsonb_object_keys(p_patch) k
   where k not in ('description', 'value_cents', 'type', 'category', 'date', 'account_id', 'card_id',
                   'is_recurring', 'tags', 'source', 'fit_id', 'competencia', 'paid_invoice_month',
                   'reconciliation_status', 'reconciled_at', 'card_final', 'card_holder', 'card_channel')
   limit 1;
  if v_bad is not null then
    raise exception 'campo não editável: %', v_bad using errcode = '22023';
  end if;

  v_origin := case when p_origin = 'bulk_undo' then 'bulk' else p_origin end;
  perform set_config('app.tx_origin', v_origin, true);
  perform set_config('app.tx_action', case when p_origin = 'bulk_undo' then 'UNDO_BULK_UPDATE' else '' end, true);

  update public.transactions t set
    description           = case when p_patch ? 'description' then p_patch->>'description' else t.description end,
    value_cents           = case when p_patch ? 'value_cents' then (p_patch->>'value_cents')::bigint else t.value_cents end,
    type                  = case when p_patch ? 'type' then p_patch->>'type' else t.type end,
    category              = case when p_patch ? 'category' then p_patch->>'category' else t.category end,
    date                  = case when p_patch ? 'date' then (p_patch->>'date')::date else t.date end,
    account_id            = case when p_patch ? 'account_id' then (p_patch->>'account_id')::uuid else t.account_id end,
    card_id               = case when p_patch ? 'card_id' then (p_patch->>'card_id')::uuid else t.card_id end,
    is_recurring          = case when p_patch ? 'is_recurring' then (p_patch->>'is_recurring')::boolean else t.is_recurring end,
    tags                  = case when p_patch ? 'tags' then array(select jsonb_array_elements_text(p_patch->'tags')) else t.tags end,
    source                = case when p_patch ? 'source' then p_patch->>'source' else t.source end,
    fit_id                = case when p_patch ? 'fit_id' then p_patch->>'fit_id' else t.fit_id end,
    competencia           = case when p_patch ? 'competencia' then p_patch->>'competencia' else t.competencia end,
    paid_invoice_month    = case when p_patch ? 'paid_invoice_month' then p_patch->>'paid_invoice_month' else t.paid_invoice_month end,
    reconciliation_status = case when p_patch ? 'reconciliation_status' then p_patch->>'reconciliation_status' else t.reconciliation_status end,
    reconciled_at         = case when p_patch ? 'reconciled_at' then (p_patch->>'reconciled_at')::timestamptz else t.reconciled_at end,
    card_final            = case when p_patch ? 'card_final' then p_patch->>'card_final' else t.card_final end,
    card_holder           = case when p_patch ? 'card_holder' then p_patch->>'card_holder' else t.card_holder end,
    card_channel          = case when p_patch ? 'card_channel' then p_patch->>'card_channel' else t.card_channel end
  where t.id = any (p_ids)
    and t.deleted_at is null;
  get diagnostics v_count = row_count;

  -- não deixa a marcação vazar para outras escritas da mesma transação
  perform set_config('app.tx_origin', '', true);
  perform set_config('app.tx_action', '', true);
  return v_count;
end;
$$;

revoke execute on function public.update_transactions_with_origin(uuid[], jsonb, text) from public, anon;
grant execute on function public.update_transactions_with_origin(uuid[], jsonb, text) to authenticated;

create or replace function public.split_transaction(p_id uuid, p_parts jsonb)
 returns uuid[]
 language plpgsql
 security invoker
 set search_path to ''
as $function$
declare
  v_uid    uuid := auth.uid();
  v_tx     public.transactions%rowtype;
  v_n      int;
  v_sum    bigint := 0;
  v_group  uuid;
  v_ids    uuid[] := '{}';
  v_new_id uuid;
  v_part   jsonb;
  v_cat    text;
  v_cents  bigint;
  i        int;
begin
  if v_uid is null then
    raise exception 'login obrigatório' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_parts is null or jsonb_typeof(p_parts) <> 'array' then
    raise exception 'partes inválidas' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_parts);
  if v_n < 2 or v_n > 20 then
    raise exception 'divida em 2 a 20 partes' using errcode = '22023';
  end if;

  -- Valida todas as partes antes de gravar qualquer coisa.
  for i in 0 .. v_n - 1 loop
    v_part := p_parts -> i;
    if jsonb_typeof(v_part) <> 'object'
       or jsonb_typeof(v_part -> 'value_cents') <> 'number'
       or jsonb_typeof(v_part -> 'category') <> 'string' then
      raise exception 'parte % inválida', i + 1 using errcode = '22023';
    end if;
    v_cents := (v_part ->> 'value_cents')::numeric;
    if v_cents <= 0 or v_cents::numeric <> (v_part ->> 'value_cents')::numeric then
      raise exception 'valor da parte % deve ser positivo e em centavos inteiros', i + 1 using errcode = '22023';
    end if;
    v_cat := btrim(v_part ->> 'category');
    if v_cat = '' or char_length(v_cat) > 60 then
      raise exception 'categoria da parte % inválida', i + 1 using errcode = '22023';
    end if;
    v_sum := v_sum + v_cents;
  end loop;

  select * into v_tx from public.transactions
   where id = p_id and user_id = v_uid and deleted_at is null
   for update;
  if not found then
    raise exception 'lançamento não encontrado' using errcode = 'P0002';
  end if;
  if v_tx.type not in ('entrada', 'saida')
     or v_tx.from_account_id is not null or v_tx.to_account_id is not null then
    raise exception 'transferência não pode ser dividida' using errcode = '22023';
  end if;
  if v_tx.installment_group_id is not null then
    raise exception 'parcela não pode ser dividida' using errcode = '22023';
  end if;
  if v_sum <> v_tx.value_cents then
    raise exception 'a soma das partes (%) precisa ser igual ao valor do lançamento (%)', v_sum, v_tx.value_cents
      using errcode = '22023', detail = 'split_sum_mismatch';
  end if;

  v_group := coalesce(v_tx.split_group_id, gen_random_uuid());
  perform set_config('app.tx_origin', 'manual', true);

  update public.transactions set
    value_cents       = (p_parts -> 0 ->> 'value_cents')::bigint,
    category          = btrim(p_parts -> 0 ->> 'category'),
    split_group_id    = v_group,
    split_total_cents = case when v_tx.split_group_id is null then v_tx.value_cents else v_tx.split_total_cents end
  where id = v_tx.id;
  v_ids := array_append(v_ids, v_tx.id);

  for i in 1 .. v_n - 1 loop
    insert into public.transactions (
      user_id, description, value_cents, type, category, date, account_id, card_id,
      is_recurring, tags, source, competencia, paid_invoice_month, reconciliation_status, reconciled_at,
      split_group_id, card_final, card_holder, card_channel
    ) values (
      v_uid, v_tx.description, (p_parts -> i ->> 'value_cents')::bigint, v_tx.type,
      btrim(p_parts -> i ->> 'category'), v_tx.date, v_tx.account_id, v_tx.card_id,
      v_tx.is_recurring, v_tx.tags, v_tx.source, v_tx.competencia, v_tx.paid_invoice_month,
      v_tx.reconciliation_status, v_tx.reconciled_at, v_group,
      v_tx.card_final, v_tx.card_holder, v_tx.card_channel
    ) returning id into v_new_id;
    v_ids := array_append(v_ids, v_new_id);
  end loop;

  perform set_config('app.tx_origin', '', true);
  return v_ids;
end;
$function$;

revoke all on function public.split_transaction(uuid, jsonb) from public, anon;
grant execute on function public.split_transaction(uuid, jsonb) to authenticated;

commit;
