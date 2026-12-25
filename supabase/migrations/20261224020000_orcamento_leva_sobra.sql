-- =============================================================================
-- Quantum Finance — levar a sobra do orçamento para o mês seguinte
--
-- budgets.carry_over: ligado, o limite do mês recebe o que sobrou da mesma
-- categoria no mês anterior. O valor da sobra não é gravado: o app calcula a
-- partir dos limites e lançamentos.
--
-- Só acrescenta uma coluna, desligada em todos os limites já criados. RLS, dono
-- imutável e histórico (planning_history) já valem para a tabela inteira.
-- =============================================================================
alter table public.budgets
  add column if not exists carry_over boolean not null default false;

comment on column public.budgets.carry_over is
  'Limite recebe a sobra da mesma categoria no mês anterior (calculada pelo app).';
