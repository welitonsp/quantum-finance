-- =============================================================================
-- Quantum Finance — dividir um lançamento entre categorias
-- Ex.: uma compra de R$ 300 no mercado vira R$ 250 em Alimentação e R$ 50 em
-- Cuidados Pessoais. O lançamento original fica com a primeira parte e as
-- outras partes são novos lançamentos ligados pelo mesmo split_group_id.
--
-- Só adiciona: 2 colunas opcionais e 1 função. Nada é apagado nem reescrito.
--   split_group_id     liga as partes de uma divisão.
--   split_total_cents  valor original, guardado só no lançamento original, para
--                      a importação reconhecer o mesmo extrato de novo.
-- A função roda com os direitos de quem chama (security invoker): as travas de
-- acesso (conta liberada e verificação em duas etapas) valem como em qualquer
-- leitura ou gravação de transactions. Tudo numa transação só.
-- Reverter: drop function public.split_transaction(uuid, jsonb); as colunas
-- podem ficar (nulas não mudam nada).
-- =============================================================================

alter table public.transactions
  add column if not exists split_group_id uuid,
  add column if not exists split_total_cents bigint;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'transactions_split_total_positive') then
    alter table public.transactions
      add constraint transactions_split_total_positive check (split_total_cents is null or split_total_cents > 0);
  end if;
end $$;

create index if not exists transactions_split_group_idx
  on public.transactions (user_id, split_group_id) where split_group_id is not null;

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
      split_group_id
    ) values (
      v_uid, v_tx.description, (p_parts -> i ->> 'value_cents')::bigint, v_tx.type,
      btrim(p_parts -> i ->> 'category'), v_tx.date, v_tx.account_id, v_tx.card_id,
      v_tx.is_recurring, v_tx.tags, v_tx.source, v_tx.competencia, v_tx.paid_invoice_month,
      v_tx.reconciliation_status, v_tx.reconciled_at, v_group
    ) returning id into v_new_id;
    v_ids := array_append(v_ids, v_new_id);
  end loop;

  perform set_config('app.tx_origin', '', true);
  return v_ids;
end;
$function$;

revoke all on function public.split_transaction(uuid, jsonb) from public, anon;
grant execute on function public.split_transaction(uuid, jsonb) to authenticated;

comment on function public.split_transaction(uuid, jsonb) is
  'Divide um lançamento entre categorias: o original fica com a 1ª parte, as outras viram lançamentos novos com o mesmo split_group_id. A soma precisa ser igual ao valor.';
