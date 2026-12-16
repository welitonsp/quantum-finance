-- =============================================================================
-- Quantum Finance — create_transfer recusa chave repetida com dados diferentes
-- Decisão D6 (CX01, 15/12/2026). Antes: mesma chave de idempotência com outra
-- origem, destino, valor ou data devolvia a transferência antiga sem erro. Agora
-- a repetição só devolve o id se o pedido for igual ao da criação (snapshot do
-- histórico); senão 23505 com detail 'idempotency_payload_mismatch'.
-- O app atual não alcança esse caminho (o formulário reenvia o pedido guardado).
-- Só CREATE OR REPLACE da função: sem DROP, sem mudança de dados. Reaplicável.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_transfer(p_from_account_id uuid, p_to_account_id uuid, p_value_cents bigint, p_date date, p_description text, p_idempotency_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid   uuid := auth.uid();
  v_tx_id uuid;
  v_existing_type text;
  v_n     int;
  v_created jsonb;
begin
  if v_uid is null then
    raise exception 'login obrigatório' using errcode = '42501';
  end if;
  if not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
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
    -- Repetição só é a mesma transferência se o pedido for igual ao da CRIAÇÃO
    -- (snapshot do histórico). Edições feitas depois não invalidam a repetição
    -- legítima do pedido original; pedido diferente com a mesma chave é recusado.
    select after into v_created
      from public.transaction_history
     where transaction_id = v_tx_id and action = 'CREATE'
     order by created_at
     limit 1;
    if v_created is null then
      select public.tx_history_snapshot(to_jsonb(t)) into v_created from public.transactions t where t.id = v_tx_id;
    end if;
    if v_created ->> 'from_account_id' is distinct from p_from_account_id::text
       or v_created ->> 'to_account_id' is distinct from p_to_account_id::text
       or (v_created ->> 'value_cents')::bigint is distinct from p_value_cents
       or (v_created ->> 'date')::date is distinct from p_date then
      raise exception 'chave de idempotência já usada por outra transferência' using errcode = '23505', detail = 'idempotency_payload_mismatch';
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
$function$;

revoke all on function public.create_transfer(uuid, uuid, bigint, date, text, text) from public, anon;
grant execute on function public.create_transfer(uuid, uuid, bigint, date, text, text) to authenticated;
