import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { CreditCard, Transaction } from '../../../shared/types/transaction';
import type { UserCategory } from '../../../shared/schemas/categorySchemas';

// ─── Mock framer-motion — sem animação, AnimatePresence renderiza direto ───────
vi.mock('framer-motion', async () => {
  const { createElement, forwardRef, Fragment } = await import('react');
  const makeEl = (tag: string) =>
    forwardRef(function MockMotion(
      { children, animate, initial, exit, transition, whileHover, whileTap, variants, custom, ...props }:
        Record<string, unknown> & { children?: React.ReactNode },
      ref: React.Ref<unknown>,
    ) {
      void animate; void initial; void exit; void transition;
      void whileHover; void whileTap; void variants; void custom;
      return createElement(tag, { ...props, ref: ref as React.Ref<never> }, children);
    });
  return {
    motion:          { div: makeEl('div'), button: makeEl('button'), span: makeEl('span') },
    AnimatePresence: ({ children }: { children?: React.ReactNode }) =>
      createElement(Fragment, null, children),
  };
});

const CATEGORIES: UserCategory[] = [
  { id: 'c-diversos', uid: 'u', name: 'Diversos', normalizedName: 'diversos', type: 'ambos',   color: '#64748b', icon: '📦', isDefault: true, isActive: true },
  { id: 'c-mercado',  uid: 'u', name: 'Mercado',  normalizedName: 'mercado',  type: 'saida',   color: '#f59e0b', icon: '🛒', isDefault: true, isActive: true },
  { id: 'c-salario',  uid: 'u', name: 'Salário',  normalizedName: 'salario',  type: 'entrada', color: '#10b981', icon: '💰', isDefault: true, isActive: true },
  // criada pela pessoa em Configurações
  { id: 'c-energia',  uid: 'u', name: 'Energia',  normalizedName: 'energia',  type: 'saida',   color: '#64748b', icon: '•',  isDefault: false, isActive: true },
];

vi.mock('../../../hooks/useCategories', () => ({
  useCategories: () => ({
    categories: CATEGORIES,
    loading: false,
    error: null,
    addCategory: vi.fn(),
    updateCategory: vi.fn(),
    deactivateCategory: vi.fn(),
  }),
}));

const mockCreateInstallment = vi.fn();
vi.mock('../../../shared/services/FirestoreService', () => ({
  FirestoreService: {
    createInstallmentGroupWithHistory: (...args: unknown[]) => mockCreateInstallment(...args),
  },
}));

// Dividir só existe com o banco Supabase.
vi.mock('../../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../../../shared/services/supabase/transactionRepoSupabase', () => ({
  splitTransactionSupabase: vi.fn(),
}));
vi.mock('../../../shared/services/supabase/receiptStorage', () => ({
  removeReceipt: vi.fn(),
  uploadReceipt: vi.fn(),
}));

import TransactionForm from '../TransactionForm';

const EDITING: Transaction = {
  id: 'tx-1',
  description: 'Compra antiga',
  value_cents: 5000 as Centavos,
  value: 50,
  type: 'saida',
  category: 'Mercado',
  date: '2026-07-01',
};

function setup() {
  render(
    <TransactionForm
      uid="uid-test"
      onSave={vi.fn(() => Promise.resolve())}
      editingTransaction={EDITING}
      onCancelEdit={vi.fn()}
      creditCards={[] as CreditCard[]}
    />,
  );
}

describe('TransactionForm — dividir com mudanças não salvas', () => {
  beforeEach(() => {
    mockCreateInstallment.mockReset();
  });

  it('libera dividir quando nada foi alterado', () => {
    setup();
    expect(screen.getByRole('button', { name: /Dividir entre categorias/ })).toBeEnabled();
    expect(screen.queryByText('Salve as alterações antes de dividir.')).toBeNull();
  });

  it('bloqueia dividir enquanto há alteração não salva', () => {
    setup();
    fireEvent.change(screen.getByPlaceholderText('Ex: Supermercado Extra'), { target: { value: 'Compra nova' } });
    expect(screen.getByRole('button', { name: /Dividir entre categorias/ })).toBeDisabled();
    expect(screen.getByText('Salve as alterações antes de dividir.')).toBeInTheDocument();
  });
});
