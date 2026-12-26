-- =============================================================================
-- Quantum Finance — bens no patrimônio (24/12/2026)
--
-- Um financiamento entra como dívida, mas o bem comprado com ele não aparecia:
-- o patrimônio líquido ficava menor do que é. Aqui a pessoa informa o bem e
-- quanto ele vale hoje.
--
-- Bem não é dinheiro disponível: esta tabela não entra em saldo, totais do
-- painel, projeção nem fatura. Só o app soma o valor, no patrimônio líquido.
--
-- Aditiva: a única troca é a lista de tabelas aceitas em planning_history, que
-- ganha 'assets' (nenhuma linha existente muda).
--
-- Desfazer: drop table public.assets. A lista maior no histórico não atrapalha.
-- =============================================================================
begin;

create table public.assets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  kind        text not null check (kind in ('imovel', 'veiculo', 'outro')),
  -- quanto vale hoje, sem descontar financiamento (a dívida já é descontada)
  value_cents bigint not null check (value_cents > 0),
  -- dia em que a pessoa informou este valor
  valued_on   date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index assets_user_idx on public.assets (user_id);

alter table public.planning_history
  drop constraint planning_history_table_name_check,
  add constraint planning_history_table_name_check
    check (table_name in ('categories', 'category_rules', 'budgets', 'goals', 'debts', 'recurring_tasks', 'assets'));

create trigger assets_server_timestamps before insert on public.assets
  for each row execute function public.force_server_timestamps();
create trigger assets_set_updated_at before update on public.assets
  for each row execute function public.set_updated_at();
create trigger assets_guard_owner before update on public.assets
  for each row execute function public.guard_owner_immutable();
create trigger assets_write_history after insert or update or delete on public.assets
  for each row execute function public.planning_write_history();

alter table public.assets enable row level security;
revoke all on public.assets from public, anon, authenticated;
grant select, insert, update, delete on public.assets to authenticated;
create policy assets_owner_select on public.assets for select to authenticated
  using (user_id = (select auth.uid()));
create policy assets_owner_insert on public.assets for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy assets_owner_update on public.assets for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy assets_owner_delete on public.assets for delete to authenticated
  using (user_id = (select auth.uid()));
create policy assets_mfa on public.assets as restrictive for all to authenticated
  using ((select public.mfa_ok())) with check ((select public.mfa_ok()));
create policy assets_allowlist on public.assets as restrictive for all to authenticated
  using ((select public.app_user_allowed())) with check ((select public.app_user_allowed()));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.assets;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
