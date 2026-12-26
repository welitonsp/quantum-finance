-- =============================================================================
-- Quantum Finance — notas fiscais guardadas, com o registro de cada item (NF01)
--
-- Uma linha por nota (chave de acesso única por pessoa), com todos os itens do
-- documento: quantidade, valor bruto, desconto, acréscimo e os tributos que a
-- própria nota informa. Nada é estimado e nada vira lançamento.
--
-- - Ler a mesma nota de novo é recusado pela chave única: não duplica.
-- - Dono lê, cria e apaga. Não há UPDATE: o documento fiscal não muda.
-- - Sem dados do comprador (CPF ou nome).
-- - O banco confere os itens: campos conhecidos, centavos inteiros, desconto
--   nunca maior que o item e soma igual ao total dos produtos.
-- =============================================================================
begin;

create function public.nfce_itens_valid(p_itens jsonb, p_produtos_cents bigint)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_key  text;
  v_num  text;
  v_soma numeric := 0;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array'
     or jsonb_array_length(p_itens) not between 1 and 990
     or octet_length(p_itens::text) > 524288 then
    return false;
  end if;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    if jsonb_typeof(v_item) <> 'object' then return false; end if;
    if jsonb_typeof(v_item->'descricao') is distinct from 'string'
       or char_length(btrim(v_item->>'descricao')) not between 1 and 240 then return false; end if;
    foreach v_key in array array['bruto_cents', 'desconto_cents', 'acrescimo_cents'] loop
      if not v_item ? v_key or jsonb_typeof(v_item->v_key) <> 'number' then return false; end if;
    end loop;

    for v_key in select jsonb_object_keys(v_item) loop
      continue when jsonb_typeof(v_item->v_key) = 'null';
      v_num := v_item->>v_key;
      if v_key = 'descricao' then
        continue;
      elsif v_key in ('bruto_cents', 'desconto_cents', 'acrescimo_cents', 'aproximado_cents', 'ibs_cents', 'cbs_cents') then
        if jsonb_typeof(v_item->v_key) <> 'number' or v_num !~ '^\d{1,15}$' then return false; end if;
      elsif jsonb_typeof(v_item->v_key) <> 'string' then
        return false;
      elsif v_key = 'codigo' then
        if char_length(v_num) not between 1 and 60 then return false; end if;
      elsif v_key = 'unidade' then
        if char_length(v_num) not between 1 and 10 then return false; end if;
      elsif v_key = 'ean' then
        if v_num !~ '^\d{8,14}$' then return false; end if;
      elsif v_key = 'ncm' then
        if v_num !~ '^\d{2,8}$' then return false; end if;
      elsif v_key in ('quantidade', 'valor_unitario') then
        if v_num !~ '^\d{1,12}(\.\d{1,10})?$' then return false; end if;
      else
        return false; -- campo desconhecido
      end if;
    end loop;

    if (v_item->>'desconto_cents')::numeric > (v_item->>'bruto_cents')::numeric then return false; end if;
    v_soma := v_soma + (v_item->>'bruto_cents')::numeric;
  end loop;
  return v_soma = p_produtos_cents;
end;
$$;
revoke all on function public.nfce_itens_valid(jsonb, bigint) from public, anon;
grant execute on function public.nfce_itens_valid(jsonb, bigint) to authenticated;

create table public.nfce_notas (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chave_acesso     text not null check (chave_acesso ~ '^\d{44}$'),
  emitente         text not null check (char_length(btrim(emitente)) between 1 and 80),
  emitente_cnpj    text not null check (emitente_cnpj ~ '^\d{14}$'),
  emitido_em       date not null,
  -- De onde veio a leitura: só o XML traz desconto, código de barras e tributos por item.
  origem           text not null check (origem in ('xml', 'html', 'pdf')),
  produtos_cents   bigint not null check (produtos_cents >= 0),
  -- Nulo = a fonte lida não informa. Zero = a nota diz que não houve.
  desconto_cents   bigint check (desconto_cents >= 0),
  acrescimo_cents  bigint check (acrescimo_cents >= 0),
  total_cents      bigint not null check (total_cents > 0),
  aproximado_cents bigint check (aproximado_cents >= 0),
  ibs_cents        bigint check (ibs_cents >= 0),
  cbs_cents        bigint check (cbs_cents >= 0),
  itens            jsonb not null,
  created_at       timestamptz not null default now(),
  constraint nfce_notas_itens_validos check (public.nfce_itens_valid(itens, produtos_cents)),
  constraint nfce_notas_nota_unica unique (user_id, chave_acesso)
);
create index nfce_notas_data_idx on public.nfce_notas (user_id, emitido_em desc);

create trigger nfce_notas_server_created_at
  before insert on public.nfce_notas
  for each row execute function public.force_server_created_at();

alter table public.nfce_notas enable row level security;
revoke all on public.nfce_notas from public, anon, authenticated;
grant select, insert, delete on public.nfce_notas to authenticated;

create policy nfce_notas_owner_select on public.nfce_notas
  for select to authenticated using (user_id = (select auth.uid()));
create policy nfce_notas_owner_insert on public.nfce_notas
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy nfce_notas_owner_delete on public.nfce_notas
  for delete to authenticated using (user_id = (select auth.uid()));
create policy nfce_notas_mfa on public.nfce_notas
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
create policy nfce_notas_allowlist on public.nfce_notas
  as restrictive for all to authenticated using (public.app_user_allowed()) with check (public.app_user_allowed());

-- Restaurar a cópia também repõe as notas. Só a lista de coleções muda.
create or replace function public.restore_copy_rows(p_table text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_cols  text;
  v_count integer;
begin
  if v_uid is null then
    raise exception 'login necessário' using errcode = 'QF401';
  end if;
  if not public.app_user_allowed() or not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_table is null or p_table not in (
    'accounts', 'credit_cards', 'categories', 'category_rules', 'budgets', 'goals', 'debts', 'assets',
    'recurring_tasks', 'transactions', 'recurring_execution_links', 'debt_payments', 'account_reconciliations',
    'ir_dependent_counts', 'score_history', 'challenges', 'shopping_lists', 'price_observations', 'nfce_tributos', 'nfce_notas') then
    raise exception 'coleção não restaurável' using errcode = '22023';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500
     or exists (select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r) <> 'object') then
    raise exception 'lote inválido' using errcode = '22023';
  end if;

  -- Só colunas que existem e que a pessoa poderia ter no arquivo. O dono é
  -- sempre quem está logado; datas do servidor e controles internos não entram.
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_catalog.pg_attribute a
   where a.attrelid = pg_catalog.to_regclass('public.' || p_table)
     and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and a.attidentity = ''
     and a.attname not in ('user_id', 'created_at', 'updated_at', 'import_hash', 'idempotency_key')
     and exists (select 1 from jsonb_array_elements(p_rows) r where r ? a.attname);
  if v_cols is null then
    raise exception 'lote inválido' using errcode = '22023';
  end if;

  -- Estas duas referências não conferem o dono pela chave estrangeira.
  if p_table = 'debt_payments' and exists (
    select 1 from jsonb_populate_recordset(null::public.debt_payments, p_rows) p
     where not exists (select 1 from public.debts d where d.id = p.debt_id and d.user_id = v_uid)
        or (p.transaction_id is not null
            and not exists (select 1 from public.transactions t where t.id = p.transaction_id and t.user_id = v_uid))) then
    raise exception 'pagamento sem a dívida ou o lançamento correspondente' using errcode = '22023';
  end if;
  -- O comprovante fica na pasta de quem o anexou; de outra conta, não abriria.
  if p_table = 'transactions' then
    select jsonb_agg(case when r ->> 'receipt_path' like v_uid::text || '/%' then r else r || '{"receipt_path": null}' end)
      into p_rows from jsonb_array_elements(p_rows) r;
  end if;

  perform set_config('app.tx_origin', 'import', true);
  execute format(
    'insert into public.%1$I (user_id, %2$s) select $1, %2$s from jsonb_populate_recordset(null::public.%1$I, $2) on conflict do nothing',
    p_table, v_cols) using v_uid, p_rows;
  get diagnostics v_count = row_count;
  perform set_config('app.tx_origin', '', true);
  return v_count;
end;
$$;

commit;
