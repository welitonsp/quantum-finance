-- QPI-03: ledger fiscal por chave e item. Não modifica registros legados.
-- Preços confirmados e tributos são gravados na mesma transação, usando
-- record_price_observation e seus limites atuais. Nenhum lançamento financeiro.
create table public.nfce_receipt_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  chave_acesso text not null check (chave_acesso ~ '^[0-9]{44}$'),
  emitente text not null,
  emitente_cnpj text not null,
  emitido_em date,
  total_cents bigint not null check (total_cents >= 0),
  soma_itens_cents bigint not null check (soma_itens_cents >= 0),
  desconto_declarado_cents bigint check (desconto_declarado_cents >= 0),
  quantidade_itens integer not null check (quantidade_itens between 1 and 500),
  fiscal_header jsonb not null,
  created_at timestamptz not null default now(),
  unique(user_id, chave_acesso),
  unique(user_id, id)
);

create table public.nfce_receipt_ledger_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  receipt_id uuid not null,
  line_no integer not null check (line_no between 1 and 500),
  descricao_fiscal text not null,
  total_cents bigint not null check (total_cents >= 0),
  desconto_cents bigint check (desconto_cents >= 0),
  fiscal_item jsonb not null,
  observation_id uuid unique references public.price_observations(id) on delete set null,
  price_registered_at timestamptz,
  foreign key (user_id, receipt_id) references public.nfce_receipt_ledger(user_id, id) on delete cascade,
  unique(receipt_id, line_no)
);

create index nfce_receipt_ledger_date_idx on public.nfce_receipt_ledger(user_id, emitido_em desc);
create index nfce_receipt_ledger_items_owner_idx on public.nfce_receipt_ledger_items(user_id, receipt_id);

alter table public.nfce_receipt_ledger enable row level security;
alter table public.nfce_receipt_ledger_items enable row level security;
revoke all on public.nfce_receipt_ledger, public.nfce_receipt_ledger_items from public, anon, authenticated;
grant select on public.nfce_receipt_ledger, public.nfce_receipt_ledger_items to authenticated;

create policy nfce_receipt_ledger_owner_select on public.nfce_receipt_ledger
  for select to authenticated using (user_id = (select auth.uid()));
create policy nfce_receipt_ledger_mfa on public.nfce_receipt_ledger
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
create policy nfce_receipt_ledger_items_owner_select on public.nfce_receipt_ledger_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy nfce_receipt_ledger_items_mfa on public.nfce_receipt_ledger_items
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- O escritor privilegiado está fora do schema exposto. A função pública é
-- apenas um wrapper invoker; os gates de identidade/MFA são internos.
create schema qf_nfce_private;
revoke all on schema qf_nfce_private from public, anon, authenticated;
grant usage on schema qf_nfce_private to authenticated;

create function qf_nfce_private.valid_key(p_key text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare v_sum int := 0; v_weight int := 2; v_i int; v_dv int;
begin
  if p_key is null or p_key !~ '^[0-9]{44}$' or substring(p_key,21,2) <> '65' then return false; end if;
  for v_i in reverse 43..1 loop
    v_sum := v_sum + substring(p_key,v_i,1)::int * v_weight;
    v_weight := case when v_weight = 9 then 2 else v_weight + 1 end;
  end loop;
  v_dv := case when v_sum % 11 in (0,1) then 0 else 11 - v_sum % 11 end;
  return v_dv = right(p_key,1)::int;
end $$;
revoke all on function qf_nfce_private.valid_key(text) from public, anon, authenticated;

create function qf_nfce_private.valid_cents(p_value jsonb, p_nullable boolean) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return p_nullable; end if;
  if jsonb_typeof(p_value) <> 'number' or p_value::text !~ '^[0-9]{1,16}$' then return false; end if;
  return p_value::text::numeric <= 9007199254740991;
end $$;
revoke all on function qf_nfce_private.valid_cents(jsonb,boolean) from public, anon, authenticated;

create function qf_nfce_private.record_receipt(p_header jsonb, p_items jsonb, p_selected jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_key text;
  v_receipt_id uuid;
  v_existing public.nfce_receipt_ledger%rowtype;
  v_item jsonb;
  v_entry jsonb;
  v_field text;
  v_line int;
  v_count int;
  v_added int := 0;
  v_skipped int := 0;
  v_selected_lines int[] := '{}';
  v_item_sum numeric := 0;
  v_date date;
  v_observed date;
  v_description text;
  v_obs uuid;
  v_registered timestamptz;
begin
  if v_uid is null or not public.mfa_ok() then
    raise exception 'verificação em duas etapas necessária' using errcode = '42501', detail = 'mfa_required';
  end if;
  if p_header is null or jsonb_typeof(p_header) <> 'object' or
     p_items is null or jsonb_typeof(p_items) <> 'array' or
     p_selected is null or jsonb_typeof(p_selected) <> 'array' then
    raise exception 'Documento inválido' using errcode = '22023';
  end if;
  if octet_length(p_header::text) + octet_length(p_items::text) + octet_length(p_selected::text) > 524288 or
     jsonb_array_length(p_items) not between 1 and 500 or
     jsonb_array_length(p_selected) not between 1 and 240 then
    raise exception 'Documento ou seleção excede limite' using errcode = '22023';
  end if;
  if not (p_header ?& array['chave_acesso','emitente','emitente_cnpj','emitido_em','source','total_cents',
       'soma_itens_cents','valor_bruto_cents','desconto_cents','aproximado_cents','ibs_cents','cbs_cents'])
     or (select count(*) from jsonb_object_keys(p_header)) <> 12 then
    raise exception 'Campos fiscais inválidos' using errcode = '22023';
  end if;
  v_key := p_header->>'chave_acesso';
  if jsonb_typeof(p_header->'chave_acesso') <> 'string' or not qf_nfce_private.valid_key(v_key)
     or jsonb_typeof(p_header->'emitente') <> 'string' or
       char_length(btrim(p_header->>'emitente')) not between 1 and 200
     or jsonb_typeof(p_header->'emitente_cnpj') <> 'string' or
       p_header->>'emitente_cnpj' !~ '^[0-9]{14}$'
     or p_header->>'emitente_cnpj' <> substring(v_key,7,14)
     or jsonb_typeof(p_header->'source') <> 'string' or p_header->>'source' not in ('html','xml','pdf') then
    raise exception 'Identidade fiscal inválida' using errcode = '22023';
  end if;
  if jsonb_typeof(p_header->'emitido_em') <> 'null' then
    if jsonb_typeof(p_header->'emitido_em') <> 'string' or p_header->>'emitido_em' !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Data fiscal inválida' using errcode = '22023';
    end if;
    v_date := (p_header->>'emitido_em')::date;
    if to_char(v_date, 'YYMM') <> substring(v_key,3,4) then
      raise exception 'Data fiscal não corresponde à chave' using errcode = '22023';
    end if;
  end if;
  v_observed := coalesce(v_date, (now() at time zone 'America/Sao_Paulo')::date);
  foreach v_field in array array['total_cents','soma_itens_cents','valor_bruto_cents','desconto_cents',
    'aproximado_cents','ibs_cents','cbs_cents'] loop
    if not qf_nfce_private.valid_cents(p_header->v_field, v_field not in ('total_cents','soma_itens_cents')) then
      raise exception 'Valor fiscal inválido' using errcode = '22023';
    end if;
  end loop;

  v_count := jsonb_array_length(p_items);
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' or
       not (v_item ?& array['description','code','ean','unit','quantity','unit_price','total_cents','discount_cents'])
       or (select count(*) from jsonb_object_keys(v_item)) <> 8 then
      raise exception 'Item fiscal inválido' using errcode = '22023';
    end if;
    foreach v_field in array array['description','code','unit','quantity','unit_price'] loop
      if jsonb_typeof(v_item->v_field) <> 'string' or char_length(v_item->>v_field) > 500 then
        raise exception 'Texto fiscal inválido' using errcode = '22023';
      end if;
    end loop;
    if char_length(btrim(v_item->>'description')) not between 1 and 500
       or char_length(v_item->>'code') > 60 or char_length(v_item->>'unit') > 30
       or char_length(v_item->>'quantity') > 64 or char_length(v_item->>'unit_price') > 64
       or (jsonb_typeof(v_item->'ean') <> 'null' and (jsonb_typeof(v_item->'ean') <> 'string' or char_length(v_item->>'ean') > 30))
       or not qf_nfce_private.valid_cents(v_item->'total_cents', false)
       or not qf_nfce_private.valid_cents(v_item->'discount_cents', true) then
      raise exception 'Detalhes fiscais inválidos' using errcode = '22023';
    end if;
    v_item_sum := v_item_sum + (v_item->>'total_cents')::numeric;
  end loop;
  if v_item_sum <> (p_header->>'soma_itens_cents')::numeric then
    raise exception 'Soma dos itens não corresponde ao documento' using errcode = '22023';
  end if;

  for v_entry in select value from jsonb_array_elements(p_selected) loop
    if jsonb_typeof(v_entry) <> 'object' or
       not (v_entry ?& array['line_no','quantity','unit','price_cents'])
       or (select count(*) from jsonb_object_keys(v_entry)) <> 4
       or jsonb_typeof(v_entry->'line_no') <> 'number' or v_entry->>'line_no' !~ '^[0-9]{1,3}$'
       or jsonb_typeof(v_entry->'quantity') <> 'string' or v_entry->>'quantity' !~ '^\d{1,6}([.,]\d{1,10})?$'
       or jsonb_typeof(v_entry->'unit') <> 'string' or v_entry->>'unit' not in ('un','kg','g','L','mL','cx','pct','dz')
       or not qf_nfce_private.valid_cents(v_entry->'price_cents', false)
       or (v_entry->>'price_cents')::bigint <= 0 then
      raise exception 'Seleção de preços inválida' using errcode = '22023';
    end if;
    v_line := (v_entry->>'line_no')::int;
    if v_line < 1 or v_line > v_count or v_line = any(v_selected_lines) then
      raise exception 'Linha inválida ou selecionada duas vezes' using errcode = '22023';
    end if;
    v_selected_lines := array_append(v_selected_lines, v_line);
  end loop;

  -- Serializa a mesma nota por titular, inclusive em abas/dispositivos distintos.
  perform pg_advisory_xact_lock(hashtextextended('nfce_receipt:' || v_uid::text || ':' || v_key, 0));
  select * into v_existing from public.nfce_receipt_ledger
    where user_id = v_uid and chave_acesso = v_key;
  if found then
    v_receipt_id := v_existing.id;
    -- A mesma nota pode chegar por outra fonte (HTML, XML ou PDF): textos,
    -- desconto do resumo e desconto por item variam com a leitura. Compara-se
    -- o que identifica o documento: total, soma, número de linhas, valor de
    -- cada linha na ordem e a data quando as duas leituras a trazem. A leitura
    -- fiscal gravada primeiro é preservada e nunca reescrita.
    if v_existing.total_cents <> (p_header->>'total_cents')::bigint
       or v_existing.soma_itens_cents <> (p_header->>'soma_itens_cents')::bigint
       or v_existing.quantidade_itens <> v_count
       or (v_existing.emitido_em is not null and v_date is not null and v_existing.emitido_em <> v_date)
       or exists (
         select 1
           from jsonb_array_elements(p_items) with ordinality as x(value, ord)
           left join public.nfce_receipt_ledger_items li
             on li.user_id = v_uid and li.receipt_id = v_receipt_id and li.line_no = x.ord
          where li.id is null or li.total_cents <> (x.value->>'total_cents')::bigint) then
      return jsonb_build_object('status','conflict','added',0,'skipped',0);
    end if;
    -- Preços complementares usam a data da nota gravada, se a nova leitura não a tiver.
    v_observed := coalesce(v_existing.emitido_em, v_observed);
  else
    -- A nota antiga pode já ter preços gravados sem vínculo. Não adivinhar.
    if exists (select 1 from public.nfce_tributos where user_id = v_uid and chave_acesso = v_key) then
      return jsonb_build_object('status','legacy_review','added',0,'skipped',0);
    end if;
    insert into public.nfce_receipt_ledger
      (user_id, chave_acesso, emitente, emitente_cnpj, emitido_em, total_cents, soma_itens_cents,
       desconto_declarado_cents, quantidade_itens, fiscal_header)
    values (v_uid, v_key, p_header->>'emitente', p_header->>'emitente_cnpj', v_date,
      (p_header->>'total_cents')::bigint, (p_header->>'soma_itens_cents')::bigint,
      (p_header->>'desconto_cents')::bigint, v_count, p_header)
    returning id into v_receipt_id;
    insert into public.nfce_receipt_ledger_items
      (user_id, receipt_id, line_no, descricao_fiscal, total_cents, desconto_cents, fiscal_item)
    select v_uid, v_receipt_id, ord::int, value->>'description', (value->>'total_cents')::bigint,
      (value->>'discount_cents')::bigint, value
      from jsonb_array_elements(p_items) with ordinality as x(value, ord);
  end if;

  for v_entry in select value from jsonb_array_elements(p_selected) loop
    v_line := (v_entry->>'line_no')::int;
    select descricao_fiscal, price_registered_at into v_description, v_registered
      from public.nfce_receipt_ledger_items where user_id = v_uid and receipt_id = v_receipt_id and line_no = v_line;
    if v_registered is not null then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    v_obs := public.record_price_observation(left(v_description,120), left(p_header->>'emitente',80),
      (v_entry->>'price_cents')::bigint, v_entry->>'quantity', v_entry->>'unit', v_observed, null::uuid);
    update public.nfce_receipt_ledger_items set observation_id = v_obs, price_registered_at = clock_timestamp()
      where user_id = v_uid and receipt_id = v_receipt_id and line_no = v_line;
    v_added := v_added + 1;
  end loop;

  -- Tributos declarados, nunca fabricados. A tabela anterior ainda alimenta seu painel.
  if (p_header->>'total_cents')::bigint > 0 and
     ((p_header->>'aproximado_cents') is not null or (p_header->>'ibs_cents') is not null or (p_header->>'cbs_cents') is not null) then
    insert into public.nfce_tributos
      (user_id,chave_acesso,emitente,emitido_em,total_cents,aproximado_cents,ibs_cents,cbs_cents)
    values (v_uid,v_key,left(p_header->>'emitente',80),v_observed,(p_header->>'total_cents')::bigint,
      (p_header->>'aproximado_cents')::bigint,(p_header->>'ibs_cents')::bigint,(p_header->>'cbs_cents')::bigint)
    on conflict (user_id,chave_acesso) do nothing;
  end if;
  -- Qualquer erro acima aborta TUDO (nota, itens, preços e tributos), sem estado parcial.
  return jsonb_build_object('status',case when v_added = 0 then 'already_imported' else 'imported' end,
     'added',v_added,'skipped',v_skipped);
end $$;
revoke all on function qf_nfce_private.record_receipt(jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function qf_nfce_private.record_receipt(jsonb,jsonb,jsonb) to authenticated;

create function public.record_nfce_receipt(p_header jsonb, p_items jsonb, p_selected jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select qf_nfce_private.record_receipt(p_header,p_items,p_selected)
$$;
revoke all on function public.record_nfce_receipt(jsonb,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.record_nfce_receipt(jsonb,jsonb,jsonb) to authenticated;
