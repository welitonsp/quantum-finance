import type { DebtCategory } from '../../hooks/useDebts';

export const CATEGORY_LABELS: Record<DebtCategory, string> = {
  emprestimo:      'Empréstimo',
  financiamento:   'Financiamento',
  cartao:          'Cartão de Crédito',
  cheque_especial: 'Cheque Especial',
  outro:           'Outro',
};

export const CATEGORY_OPTIONS: DebtCategory[] = [
  'emprestimo', 'financiamento', 'cartao', 'cheque_especial', 'outro',
];

/** Categoria de lançamento que corresponde ao tipo da dívida. */
export const DEBT_CATEGORY_NAMES: Partial<Record<DebtCategory, string>> = {
  financiamento: 'Financiamentos',
  emprestimo: 'Empréstimos',
};
