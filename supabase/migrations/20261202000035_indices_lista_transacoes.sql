-- =============================================================================
-- Quantum Finance — índices para as consultas da lista de transações
--
-- A lista padrão ordena por created_at desc, id desc (só ativas) e roda a cada
-- evento em tempo real; o filtro por categoria ordena por date desc, id desc.
-- Nenhum dos dois tinha índice: com o histórico crescendo, o banco ordenava a
-- tabela inteira do usuário a cada recarga. Só cria índices; sem DROP.
-- =============================================================================

create index if not exists transactions_user_created_idx
  on public.transactions (user_id, created_at desc, id desc)
  where deleted_at is null;

create index if not exists transactions_user_category_date_idx
  on public.transactions (user_id, category, date desc, id desc)
  where deleted_at is null;
