-- =============================================================================
-- Quantum Finance — impostos das compras (NFC-e)
--
-- Guarda, por nota fiscal lida, os impostos que a PRÓPRIA nota informa:
-- tributos aproximados (Lei 12.741/2012) e, na Reforma Tributária, IBS e CBS.
-- Nada é estimado: o app só copia o que veio na NFC-e colada pelo usuário.
--
-- - Uma linha por nota e por usuário (chave de acesso única): ler a mesma nota
--   de novo não duplica o total do mês.
-- - Dono lê, cria e apaga. Não há UPDATE (a nota fiscal não muda).
-- - Sem CPF do comprador nem itens: só emitente (dado público da loja),
--   data, total e impostos.
-- - created_at é sempre do servidor; MFA exigido como nas demais tabelas.
-- =============================================================================

create table public.nfce_tributos (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chave_acesso     text not null check (chave_acesso ~ '^\d{44}$'),
  emitente         text not null check (char_length(btrim(emitente)) between 1 and 80),
  emitido_em       date not null,
  total_cents      bigint not null check (total_cents > 0),
  aproximado_cents bigint check (aproximado_cents >= 0),
  ibs_cents        bigint check (ibs_cents >= 0),
  cbs_cents        bigint check (cbs_cents >= 0),
  created_at       timestamptz not null default now(),
  constraint nfce_tributos_algum_valor check (
    aproximado_cents is not null or ibs_cents is not null or cbs_cents is not null
  ),
  constraint nfce_tributos_nota_unica unique (user_id, chave_acesso)
);
create index nfce_tributos_mes_idx on public.nfce_tributos (user_id, emitido_em desc);

create trigger nfce_tributos_server_created_at
  before insert on public.nfce_tributos
  for each row execute function public.force_server_created_at();

alter table public.nfce_tributos enable row level security;
revoke all on public.nfce_tributos from anon;
revoke update on public.nfce_tributos from authenticated;

create policy nfce_tributos_owner_select on public.nfce_tributos
  for select to authenticated using (user_id = (select auth.uid()));
create policy nfce_tributos_owner_insert on public.nfce_tributos
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy nfce_tributos_owner_delete on public.nfce_tributos
  for delete to authenticated using (user_id = (select auth.uid()));
create policy nfce_tributos_mfa on public.nfce_tributos
  as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok());
