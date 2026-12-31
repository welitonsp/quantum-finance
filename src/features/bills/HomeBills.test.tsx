import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import { mapBill, type Bill } from './bills';
import { HomeBills } from './HomeBills';

const state = vi.hoisted(() => ({ bills: [] as unknown[] }));
vi.mock('./useBills', () => ({ useBills: () => ({ bills: state.bills as Bill[], loading: false, failed: false, refresh: vi.fn() }) }));
vi.mock('./BillSuggestions', () => ({ BillSuggestions: () => null }));

// Dados fictícios.
const bill = (over: Record<string, unknown>) => mapBill({
  kind: 'conta', ref_id: 't1', month: '2027-01', description: 'Condomínio', category: 'Moradia', amount_cents: 40_000,
  due_date: '2027-01-10', status: 'a_vencer', auto_post: false, frequency: 'mensal', ...over,
});
const card = (status: string) => bill({ kind: 'cartao', ref_id: 'c1', month: '2026-11', description: 'Cartão Aurora', amount_cents: 600_000, due_date: '2027-01-05', status });
const school = ['08', '09', '10', '11'].map(m => ({
  id: `x${m}`, type: 'saida', category: 'Educação', source: 'csv', value: 0, description: 'PIX ESCOLA MAR', value_cents: 150_000, date: `2026-${m}-20`,
} as unknown as Transaction));

function show(bills: Bill[], transactions: Transaction[] = []) {
  state.bills = bills;
  render(<HomeBills uid="u" accounts={[]} onOpen={vi.fn()} onOpenMonths={vi.fn()} onOpenDebts={vi.fn()}
    sources={{ status: 'ready', tasks: [], debts: [], cards: [], transactions }} />);
  return screen.getByTestId('divida-do-mes');
}
const text = (el: HTMLElement) => el.textContent!.replace(/\u00a0/g, ' ');

describe('quanto falta pagar em Hoje', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-31T15:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('destaca o que falta e separa as contas certas da previsão', () => {
    const el = show([card('paga'), bill({})], school);
    expect(within(el).getByRole('heading')).toHaveTextContent('Falta pagar em janeiro');
    expect(text(el)).toContain('R$ 1.900,00Do total de R$ 7.900,00, você já pagou R$ 6.000,00.');
    expect(text(within(el).getByRole('group', { name: 'Contas certas' }))).toBe('Contas certasR$ 400,00Contas cadastradasR$ 400,00');
    expect(text(within(el).getByRole('group', { name: 'Previsão' }))).toContain('R$ 1.500,00');
    // A escola de dezembro ainda não apareceu no extrato: é previsão, não conta em atraso.
    expect(text(el)).toContain('Fora desta soma: R$ 1.500,00 de dezembro, previstos pelo extrato.');
  });

  it('sem nada pago, não fala em total nem em previsão que não existe', () => {
    const el = show([card('a_vencer')]);
    expect(text(el)).toContain('R$ 6.000,00');
    expect(text(el)).not.toMatch(/já pagou|Fora desta soma/);
    expect(within(el).queryByRole('group', { name: 'Previsão' })).toBeNull();
  });

  it('com tudo pago, diz que o mês está pago', () => {
    const el = show([card('paga')]);
    expect(within(el).getByRole('heading')).toHaveTextContent('Tudo pago em janeiro');
    expect(within(el).queryByRole('group')).toBeNull();
  });
});
