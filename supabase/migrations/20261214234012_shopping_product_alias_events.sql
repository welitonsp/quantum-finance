-- QPI-02: memória pessoal de famílias/categorias confirmadas em NFC-e.
-- Eventos append-only; uma reversão não apaga nem reescreve o histórico.
-- O identificador é ESCOPO + descrição normalizada (mais emitente/código
-- quando fiscal). Uma família NÃO é um SKU, e nunca altera observações de preço.
create table public.shopping_product_alias_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  request_id uuid not null,
  scope text not null check (scope in ('description', 'issuer')),
  source_description text not null
    check (char_length(btrim(source_description)) between 1 and 120 and source_description !~ '[[:cntrl:]]'),
  description_key text not null
    check (char_length(description_key) between 1 and 180 and description_key = btrim(description_key)
        and description_key ~ '^[a-z0-9., ]+$'),
  issuer_cnpj text,
  fiscal_code text,
  event_type text not null check (event_type in ('confirm', 'revert')),
  family text,
  category text,
  created_at timestamptz not null default clock_timestamp(),
  constraint shopping_product_alias_request_unique unique (user_id, request_id),
  constraint shopping_product_alias_scope_check check (
    (scope = 'description' and issuer_cnpj is null and fiscal_code is null) or
    (scope = 'issuer' and issuer_cnpj is not null and issuer_cnpj ~ '^[0-9]{14}$'
      and fiscal_code is not null and char_length(btrim(fiscal_code)) between 1 and 60
      and fiscal_code !~ '[[:cntrl:]]')
  ),
  constraint shopping_product_alias_event_check check (
    (event_type = 'revert' and family is null and category is null) or
    (event_type = 'confirm' and family is not null and category is not null
      and char_length(btrim(family)) between 1 and 80 and family !~ '[[:cntrl:]]'
      and category in ('Mercearia', 'Hortifruti', 'Carnes e peixes', 'Frios e laticínios',
        'Padaria', 'Bebidas', 'Limpeza', 'Higiene e beleza', 'Pet', 'Farmácia'))
  )
);

create index shopping_product_alias_events_lookup_idx
  on public.shopping_product_alias_events
  (user_id, scope, issuer_cnpj, fiscal_code, description_key, created_at desc, id desc);

alter table public.shopping_product_alias_events enable row level security;
revoke all on public.shopping_product_alias_events from public, anon, authenticated;
grant select on public.shopping_product_alias_events to authenticated;
-- O cliente não pode indicar o titular, ID do evento nem timestamp.
grant insert (request_id, scope, source_description, description_key, issuer_cnpj,
  fiscal_code, event_type, family, category) on public.shopping_product_alias_events to authenticated;

create policy shopping_product_alias_owner_select on public.shopping_product_alias_events
  for select to authenticated using (user_id = (select auth.uid()));
create policy shopping_product_alias_owner_insert on public.shopping_product_alias_events
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy shopping_product_alias_events_mfa on public.shopping_product_alias_events
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());

-- PostgreSQL 15+: a view atua com os privilégios do chamador e respeita RLS.
-- Escolhe o evento mais recente ANTES de filtrar reversões, evitando ressuscitar
-- uma classificação anterior. UUID desempata timestamps iguais de modo estável.
create view public.shopping_product_aliases_current with (security_invoker = true) as
select id, user_id, scope, source_description, description_key, issuer_cnpj,
       fiscal_code, family, category, created_at
from (
  select distinct on (user_id, scope, issuer_cnpj, fiscal_code, description_key)
    id, user_id, scope, source_description, description_key, issuer_cnpj,
    fiscal_code, event_type, family, category, created_at
  from public.shopping_product_alias_events
  order by user_id, scope, issuer_cnpj, fiscal_code, description_key, created_at desc, id desc
) latest
where event_type = 'confirm';

revoke all on public.shopping_product_aliases_current from public, anon, authenticated;
grant select on public.shopping_product_aliases_current to authenticated;
