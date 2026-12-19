import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import { toCentavos } from '../../shared/types/money';
import { familyReview } from './tax/familyReview';
import FamilyReview from './FamilyReview';

const tx: Transaction = { id: 'a', uid: 'u', description: 'Colégio Modelo', date: '2026-01-10',
  category: 'Outros', type: 'saida', value_cents: toCentavos('420,00') };
const props = { uid: 'u', year: 2026, dependents: 1, payrollHealth: 30000,
  history: { transactions: [tx], loading: false, error: false, reload: vi.fn() } };

describe('Conferência familiar', () => {
  it('filtra por conta, ano, exclusão e tipo, sem repetir o mesmo ID', () => {
    const ignored: Partial<Transaction>[] = [{ uid: 'v' }, { date: '2025-11-02' }, { isDeleted: true },
      { type: 'transferencia' }, { type: 'entrada' }, { paidInvoiceMonth: '2026-01' }, { description: 'Mercado' }];
    const list = [tx, tx, ...ignored.map((fields, i) => ({ ...tx, ...fields, id: String(i) }))];
    expect(familyReview(list, 'u', 2026)).toMatchObject([{ kind: 'education', duplicate: false }]);
    expect(familyReview(list, '', 2026)).toHaveLength(0);
  });
  it('sinaliza IPASGO repetido e devolução sem excluir documentos', () => {
    const plan = { ...tx, description: 'IPASGO' };
    const rows = familyReview([plan, { ...plan, id: 'b' },
      { ...plan, id: 'c', type: 'entrada', description: 'Reembolso IPASGO' }], 'u', 2026);
    expect(rows).toMatchObject([{ kind: 'health', duplicate: true }, { duplicate: true }, { reversal: true }]);
  });
  it('não usa valor legado nem força categoria ambígua', () => {
    const legacy: Transaction = { id: 'z', description: 'Clínica Escola', type: 'despesa', category: 'Educação', date: tx.date, value: 42 };
    expect(familyReview([legacy], 'u', 2026)).toMatchObject([{ amount: null, kind: null }]);
  });
  it('mantém folha separada e permite retirar o item do subtotal', () => {
    render(<FamilyReview {...props} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    expect(screen.getByText(/Saúde na ficha/)).toHaveTextContent('300,00');
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'Dependente 1' } });
    expect(screen.getByText(/Dependente 1 · Saúde/)).toHaveTextContent('420,00');
    fireEvent.change(select, { target: { value: 'Já consta na folha ou no ajuste' } });
    expect(screen.queryByText(/Pagamentos brutos/)).toBeNull();
  });
  it('não soma duplicatas mesmo se atribuídas', () => {
    render(<FamilyReview {...props} history={{ ...props.history, transactions: [tx, { ...tx, id: 'b' }] }} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    for (const field of screen.getAllByRole('combobox')) fireEvent.change(field, { target: { value: 'Titular' } });
    expect(screen.queryByText(/Pagamentos brutos/)).toBeNull();
  });
  it('distingue falha de histórico vazio', () => {
    render(<FamilyReview {...props} history={{ ...props.history, error: true }} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    fireEvent.click(screen.getByText(/Tentar novamente/));
    expect(props.history.reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(tx.description)).toBeNull();
  });
});
