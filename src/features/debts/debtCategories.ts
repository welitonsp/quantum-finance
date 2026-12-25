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
