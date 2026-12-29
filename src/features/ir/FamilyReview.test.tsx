import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  it.each(['Reembolso', 'Reembolsos', 'Estornos', 'Devoluções', 'Cancelamentos'])(
    'sinaliza IPASGO repetido e crédito de %s sem excluir documentos', motivo => {
      const plan = { ...tx, description: 'IPASGO' };
      const rows = familyReview([plan, { ...plan, id: 'b' },
        { ...plan, id: 'c', type: 'entrada', description: motivo + ' IPASGO' }], 'u', 2026);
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
    expect(screen.queryByText(/Dependente 1 · Saúde/)).toBeNull();
  });
  it('mantém duplicatas pendentes até a exclusão explícita, mesmo se atribuídas', () => {
    const onPending = vi.fn();
    render(<FamilyReview {...props} onPending={onPending} history={{ ...props.history, transactions: [tx, { ...tx, id: 'b' }] }} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    for (const field of screen.getAllByRole('combobox')) fireEvent.change(field, { target: { value: 'Titular' } });
    expect(screen.getAllByText(/Possível duplicidade/)).toHaveLength(2);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(onPending).toHaveBeenLastCalledWith(2);
  });
  it('distingue falha de histórico vazio', () => {
    render(<FamilyReview {...props} history={{ ...props.history, error: true }} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    fireEvent.click(screen.getByText(/Tentar novamente/));
    expect(props.history.reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(tx.description)).toBeNull();
  });
});

const clinic: Transaction = { ...tx, description: 'Clínica Central', receiptPath: 'u/nota.pdf' };
const refund: Transaction = { ...clinic, id: 'b', description: 'Reembolso saúde', type: 'entrada',
  date: '2026-02-10', value_cents: toCentavos('120,00') };
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
function startReview(transactions: Transaction[]) {
  const result = render(<FamilyReview {...props} history={{ ...props.history, transactions }} />);
  fireEvent.click(screen.getByText(/Conferir saúde/));
  change(/Conferência de Clínica/, 'Dependente 1');
  return result;
}
describe('Conciliação por beneficiário', () => {
  it('exige confirmação mesmo com anexo e vincula o reembolso uma vez', () => {
    startReview([clinic, refund]);
    expect(screen.getByText(/Devoluções a conferir/)).toBeVisible();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    change(/Destino de Reembolso/, 'a');
    expect(screen.getByRole('checkbox')).toBeEnabled();
    expect(screen.getByText(/Aguardando conferência/)).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText(/Líquido conferido ·/)).toHaveTextContent('300,00');
    change(/Conferência de Clínica/, 'Titular');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByText(/Devoluções a conferir/)).toBeVisible();
  });
  it('impede saldo negativo ao acumular dois reembolsos', () => {
    startReview([clinic, refund, { ...refund, id: 'c', date: '2026-03-01', value_cents: toCentavos('320,00') }]);
    for (const option of screen.getAllByLabelText(/Destino de Reembolso/)) fireEvent.change(option, { target: { value: 'a' } });
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText(/Reembolso maior/)).toBeVisible();
    expect(screen.queryByText(/Líquido conferido de/)).toBeNull();
  });
  it('confirma o reembolso integral sem enviar valor à simulação', () => {
    const onConfirmed = vi.fn();
    render(<FamilyReview {...props} onConfirmed={onConfirmed}
      history={{ ...props.history, transactions: [clinic, { ...refund, value_cents: toCentavos('420,00') }] }} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    change(/Conferência de Clínica/, 'Titular');
    expect(screen.getByRole('checkbox')).toBeDisabled();
    change(/Destino de Reembolso/, 'a');
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText(/Líquido conferido de/)).toHaveTextContent('0,00');
    expect(onConfirmed).toHaveBeenLastCalledWith({ health: 0, education: [0, 0], count: 0 });
  });
  it('impede vínculos com data anterior ou categoria diferente', () => {
    startReview([clinic, { ...refund, date: '2026-01-01' }, { ...refund, id: 'c', description: 'Estorno escola' }]);
    for (const el of screen.getAllByLabelText(/Destino de/)) expect(el.querySelector('option[value="a"]')).toBeNull();
  });
  it('registra pagamento escolar conferido e retira o valor quando já consta no ajuste', () => {
    render(<FamilyReview {...props} />);
    fireEvent.click(screen.getByText(/Conferir saúde/));
    change(/Conferência de Colégio/, 'Dependente 1');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText(/Líquido conferido ·/)).toHaveTextContent('420,00');
    change(/Conferência de Colégio/, 'Já consta na folha ou no ajuste');
    expect(screen.queryByText(/Líquido conferido ·/)).toBeNull();
  });
  it('descarta confirmação ao atualizar a movimentação e oculta anexos de outra conta', () => {
    const page = startReview([clinic]);
    expect(screen.getByText('Abrir comprovante')).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    page.rerender(<FamilyReview {...props} history={{ ...props.history, transactions: [{ ...clinic, receiptPath: 'outra/nota.pdf' }] }} />);
    expect(screen.queryByText('Abrir comprovante')).toBeNull();
    expect(screen.queryByText(/Líquido conferido ·/)).toBeNull();
  });
});

it('abre um anexo no serviço privado sem marcar o pagamento como conferido', async () => {
  const tab = { opener: window, location: { href: '' } };
  const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
  const storage = await import('../../shared/services/supabase/receiptStorage');
  const url = vi.spyOn(storage, 'getReceiptUrl').mockResolvedValue('https://example.invalid/nota');
  try {
    startReview([clinic]);
    fireEvent.click(screen.getByText('Abrir comprovante'));
    await waitFor(() => expect(tab.location.href).toBe('https://example.invalid/nota'));
    expect(url).toHaveBeenCalledWith('u/nota.pdf');
    expect(tab.opener).toBeNull();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
  } finally {
    open.mockRestore();
    url.mockRestore();
  }
});

it('volta a contar a despesa pendente quando a classificação é desfeita', () => {
  const onPending = vi.fn();
  render(<FamilyReview {...props} onPending={onPending} history={{ ...props.history, transactions: [clinic] }} />);
  expect(onPending).toHaveBeenLastCalledWith(1);
  fireEvent.click(screen.getByText(/Conferir saúde/));
  change(/Conferência de Clínica/, 'Titular');
  fireEvent.click(screen.getByRole('checkbox'));
  expect(onPending).toHaveBeenLastCalledWith(0);
  change(/Conferência de Clínica/, '');
  expect(onPending).toHaveBeenLastCalledWith(1);
});
