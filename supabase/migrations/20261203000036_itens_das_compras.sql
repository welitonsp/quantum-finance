-- Itens das listas de compras validados no banco (achado do QA 2026-12-03).
-- Antes, `shopping_lists.items` só exigia ser um array de até 200 posições:
-- qualquer cliente podia gravar item sem nome, quantidade "abc", preço negativo
-- ou campos estranhos. A regra espelha o shoppingListItemCreateSchema do app.
-- Idempotente e sem DROP.
create or replace function public.shopping_items_valid(p_items jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_key  text;
  v_num  text;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    return false;
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then return false; end if;

    -- só os campos conhecidos
    for v_key in select jsonb_object_keys(v_item) loop
      if v_key not in ('id', 'productName', 'quantity', 'unit', 'estimatedUnitPriceCents',
                       'estimatedTotalCents', 'actualUnitPriceCents', 'actualTotalCents',
                       'store', 'checked', 'notes', 'createdAt', 'checkedAt') then
        return false;
      end if;
    end loop;

    -- obrigatórios
    if jsonb_typeof(v_item->'id') is distinct from 'string'
       or char_length(v_item->>'id') not between 1 and 64 then return false; end if;
    if jsonb_typeof(v_item->'productName') is distinct from 'string'
       or char_length(btrim(v_item->>'productName')) not between 1 and 120 then return false; end if;
    if jsonb_typeof(v_item->'quantity') is distinct from 'string'
       or (v_item->>'quantity') !~ '^\d{1,9}([.,]\d{1,6})?$'
       or (v_item->>'quantity') ~ '^[0.,]+$' then return false; end if;
    if jsonb_typeof(v_item->'unit') is distinct from 'string'
       or (v_item->>'unit') not in ('un', 'kg', 'g', 'L', 'mL', 'cx', 'pct', 'dz') then return false; end if;
    if jsonb_typeof(v_item->'checked') is distinct from 'boolean' then return false; end if;
    if jsonb_typeof(v_item->'createdAt') is distinct from 'string'
       or char_length(v_item->>'createdAt') > 40 then return false; end if;

    -- centavos inteiros, não negativos e seguros para o JavaScript
    foreach v_key in array array['estimatedUnitPriceCents', 'estimatedTotalCents',
                                 'actualUnitPriceCents', 'actualTotalCents'] loop
      if v_item ? v_key then
        if jsonb_typeof(v_item->v_key) <> 'number' then return false; end if;
        v_num := v_item->>v_key;
        if v_num !~ '^\d{1,16}$' or v_num::numeric > 9007199254740991 then return false; end if;
      elsif v_key in ('estimatedUnitPriceCents', 'estimatedTotalCents') then
        return false;
      end if;
    end loop;

    -- opcionais
    if v_item ? 'store' and (jsonb_typeof(v_item->'store') <> 'string'
       or char_length(v_item->>'store') > 80) then return false; end if;
    if v_item ? 'notes' and (jsonb_typeof(v_item->'notes') <> 'string'
       or char_length(v_item->>'notes') > 200) then return false; end if;
    if v_item ? 'checkedAt' and (jsonb_typeof(v_item->'checkedAt') <> 'string'
       or char_length(v_item->>'checkedAt') > 40) then return false; end if;
  end loop;
  return true;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'shopping_lists_items_valid'
      and conrelid = 'public.shopping_lists'::regclass
  ) then
    alter table public.shopping_lists
      add constraint shopping_lists_items_valid check (public.shopping_items_valid(items));
  end if;
end $$;
