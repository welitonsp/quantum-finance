// Dívidas · lote D — pagamentos de dívidas achados nos lançamentos importados.
// Dados fictícios; taxa zero para a parcela esperada ser exata.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { Transaction } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';

const sb = vi.hoisted(() => {
  const limit = vi.fn();
  const order = { range: limit };
  const is = { order: vi.fn(() => order) };
  const not = { is: vi.fn(() => is) };
  const select = { not: vi.fn(() => not) };
  return { rpc: vi.fn(), from: vi.fn(() => ({ select: vi.fn(() => select) })), limit };
});
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ rpc: sb.rpc, from: sb.from }) }));
vi.mock('../../hooks/supabase/useSupabaseTable', () => ({
  notifyLocalChange: vi.fn(),
  tableChannelName: (table: string, uid: string) => `${table}:${uid}`,
}));
vi.mock('../../shared/lib/txDate', () => ({ parseTxDate: (iso: string) => new Date(iso), todayLocalISO: (at?: Date) => at?.toISOString().slice(0, 10) ?? '2026-12-18' }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { debtKeywords, findDebtPaymentCandidates, importAmortizationCents, importPaymentPlan, scoreMatch } from './debtPaymentMatch';
import DebtImportSuggestions from './DebtImportSuggestions';
import { listLinkedTransactionIds } from './debtPayments';

function debt(over: Partial<Debt> & Pick<Debt, 'id' | 'name'>): Debt {
  return {
    uid: 'u1', creditor: '', totalCents: 1200000 as Centavos, remainingCents: 1000000 as Centavos,
    interestRate: 0, installments: 24, paidInstallments: 4, dueDayOfMonth: 10, startDate: '2026-01-10',
    category: 'emprestimo', active: true, createdAt: '', updatedAt: '',
    ...over,
  };
}
function tx(over: Partial<Transaction> & Pick<Transaction, 'id' | 'description'>): Transaction {
  return { type: 'saida', category: 'Outros', date: '2026-12-10', value_cents: 50000 as Centavos, schemaVersion: 2, ...over } as Transaction;
}

// parcela esperada: 1.000.000 / 20 = 50.000 (R$ 500,00)
const consignado = debt({ id: 'd1', name: 'Empréstimo Caixa', creditor: 'Caixa Econômica' });
const carro = debt({ id: 'd2', name: 'Financiamento carro', creditor: 'Banco Azul', remainingCents: 3000000 as Centavos, installments: 40, paidInstallments: 10 });

const base = {
  debts: [consignado, carro],
  linkedTransactionIds: new Set<string>(),
  dismissedTransactionIds: new Set<string>(),
  todayISO: '2026-12-18',
};

describe('Dívidas · lote D — motor', () => {
  it('palavras da dívida ignoram termos genéricos e o marcador do contracheque', () => {
    expect(debtKeywords({ name: 'Empréstimo Caixa (rubrica 123456)', creditor: 'Banco Azul' })).toEqual(['CAIXA', 'AZUL']);
  });

  it('precisa de dois sinais: nome+palavra, nome+valor ou palavra+valor', () => {
    expect(scoreMatch('PARCELA EMPRESTIMO CAIXA', 12345, consignado)).toBe(3);
    expect(scoreMatch('CAIXA ECONOMICA', 50000, consignado)).toBe(4);
    expect(scoreMatch('PRESTACAO 05/24', 50200, consignado)).toBe(3);
    expect(scoreMatch('MERCADO CAIXA', 12345, consignado)).toBe(0);
    expect(scoreMatch('PADARIA', 50000, consignado)).toBe(0);
  });

  it('acha o pagamento certo e deixa de fora fatura, cartão, parcelado, entrada, antigos e já ligados', () => {
    const list = findDebtPaymentCandidates({
      ...base,
      linkedTransactionIds: new Set(['t-ligado']),
      dismissedTransactionIds: new Set(['t-ignorado']),
      transactions: [
        tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24' }),
        tx({ id: 't2', description: 'FINANC VEICULO BANCO AZUL', value_cents: 100000 as Centavos, date: '2026-12-05' }),
        tx({ id: 't-fatura', description: 'PAGTO FATURA CAIXA', paidInvoiceMonth: '2026-12' }),
        tx({ id: 't-cartao', description: 'EMPRESTIMO CAIXA', cardId: 'c1' }),
        tx({ id: 't-parcelado', description: 'LOJA PARC 03/10 CAIXA', installmentGroupId: 'g1' }),
        tx({ id: 't-entrada', description: 'EMPRESTIMO CAIXA', type: 'entrada' }),
        tx({ id: 't-velho', description: 'EMPRESTIMO CAIXA', date: '2026-08-01' }),
        tx({ id: 't-futuro', description: 'EMPRESTIMO CAIXA', date: '2026-12-25' }),
        tx({ id: 't-ligado', description: 'EMPRESTIMO CAIXA' }),
        tx({ id: 't-ignorado', description: 'EMPRESTIMO CAIXA' }),
      ],
    });
    expect(list.map(c => [c.transactionId, c.debtId])).toEqual([['t1', 'd1'], ['t2', 'd2']]);
    expect(list[0]).toMatchObject({ amountCents: 50000, dateISO: '2026-12-10', source: 'extrato', alternativeDebtIds: [] });
  });

  it('empate entre dívidas vira escolha; dívida quitada não entra', () => {
    const list = findDebtPaymentCandidates({
      ...base,
      debts: [consignado, debt({ id: 'd3', name: 'Outro empréstimo', creditor: 'Caixa' }), debt({ id: 'd4', name: 'Quitada Caixa', active: false })],
      transactions: [tx({ id: 't1', description: 'EMPRESTIMO CAIXA', value_cents: 99 as Centavos })],
    });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ debtId: 'd1', alternativeDebtIds: ['d3'] });
  });
});

describe('Dívidas · lote D — lançamento dividido', () => {
  it('lançamento dividido em partes fica fora do um toque', () => {
    const partes = [
      tx({ id: 'orig', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 30000 as Centavos, splitGroupId: 'g1' }),
      tx({ id: 'parte2', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 20000 as Centavos, splitGroupId: 'g1' }),
      tx({ id: 'outro', description: 'PARC EMPRESTIMO CAIXA 06/24', splitGroupId: 'g2' }),
    ];
    const found = findDebtPaymentCandidates({ ...base, transactions: partes, linkedTransactionIds: new Set(['orig']) });
    expect(found).toEqual([]);
    // sem divisão, o mesmo pagamento é sugerido
    expect(findDebtPaymentCandidates({ ...base, transactions: [tx({ id: 'inteiro', description: 'PARC EMPRESTIMO CAIXA 06/24' })] })
      .map(c => c.transactionId)).toEqual(['inteiro']);
  });
});

describe('Dívidas · valor combinado entre pessoas', () => {
  const fulana = debt({ id: 'f', name: 'Empréstimo Fulana', creditor: 'Fulana', remainingCents: 420_000 as Centavos, fixedPaymentCents: 25_000 as Centavos, createdAt: '2026-12-05T15:00:00Z' });
  const pix = (id: string, cents: number, date = '2026-12-10') => tx({ id, description: 'PIX TRANSF FULANA 10 12', value_cents: cents as Centavos, date });

  it('sugere o Pix de qualquer valor pelo nome, mas não o que é de antes do cadastro', () => {
    const found = findDebtPaymentCandidates({ ...base, debts: [fulana], transactions: [
      pix('dobro', 50_000), pix('menos', 13_700), pix('passa', 500_000), pix('antigo', 25_000, '2026-11-30'), tx({ id: 'outro', description: 'PIX BELTRANO', value_cents: 13_700 as Centavos }),
    ] });
    expect(found.map(c => c.transactionId).sort()).toEqual(['dobro', 'menos']);
  });

  it('todo pagamento conta e abate o que foi pago', () => {
    expect(importPaymentPlan(50_000, fulana)).toEqual({ abatedCents: 50_000, countsInstallment: true, needsManual: false });
    expect(importPaymentPlan(13_700, fulana)).toEqual({ abatedCents: 13_700, countsInstallment: true, needsManual: false });
    expect(importPaymentPlan(5_000, { ...fulana, remainingCents: 20_000 as Centavos, installments: 5, paidInstallments: 4 }).countsInstallment).toBe(true);
  });
});

describe('Dívidas · lote D — quanto sai do saldo', () => {
  it('sem taxa, abate o valor pago; com taxa, só a amortização; a última parcela quita', () => {
    expect(importAmortizationCents(50000, consignado)).toBe(50000);
    // saldo 1.000.000 a 2% a.m. → juros 20.000; parcela 62.000 amortiza 42.000
    expect(importAmortizationCents(62000, { ...consignado, interestRate: 0.02 })).toBe(42000);
    // parcela menor que os juros: abate ao menos 1 centavo, nunca negativo
    expect(importAmortizationCents(10000, { ...consignado, interestRate: 0.02 })).toBe(1);
    // última parcela: abate só o que foi pago; menor que o saldo não conta a parcela
    expect(importPaymentPlan(30000, { ...consignado, paidInstallments: 23 })).toEqual({ abatedCents: 30000, countsInstallment: false, needsManual: false });
    expect(importPaymentPlan(1000000, { ...consignado, paidInstallments: 23 })).toEqual({ abatedCents: 1000000, countsInstallment: true, needsManual: false });
    expect(importPaymentPlan(50000, consignado)).toEqual({ abatedCents: 50000, countsInstallment: true, needsManual: false });
    // parcial em dívida com juros: só à mão
    expect(importPaymentPlan(31000, { ...consignado, interestRate: 0.02 }).needsManual).toBe(true);
    // parcela esperada R$ 500,00: pagar R$ 100,00 é parcial, não conta parcela; R$ 480,00 está na folga
    expect(importPaymentPlan(10000, consignado)).toEqual({ abatedCents: 10000, countsInstallment: false, needsManual: false });
    expect(importPaymentPlan(48000, consignado)).toEqual({ abatedCents: 48000, countsInstallment: true, needsManual: false });
    expect(importAmortizationCents(2000000, consignado)).toBe(1000000);
    // SAC: 1.000 do saldo + 600 de juros + 15 de taxas; o depósito arredondado não adianta a dívida
    const imovel = { remainingCents: 12_000_000 as never, interestRate: 0.005, installments: 200, paidInstallments: 80, amortization: 'sac' as const, monthlyFeeCents: 1_500 as never };
    expect(importPaymentPlan(162_000, imovel)).toEqual({ abatedCents: 100_000, countsInstallment: true, needsManual: false });
    expect(importPaymentPlan(100_000, imovel)).toEqual({ abatedCents: 38_500, countsInstallment: false, needsManual: true });
    expect(importAmortizationCents(500, { ...consignado, remainingCents: 0 as never })).toBe(0);
  });
});

describe('Dívidas · lote D — tela', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    sb.limit.mockResolvedValue({ data: [{ transaction_id: 't-ligado' }], error: null });
  });

  const transactions = [
    tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24' }),
    tx({ id: 't-ligado', description: 'PARC EMPRESTIMO CAIXA 04/24', date: '2026-11-10' }),
  ];

  it('lista o que achou e abate com um toque, ligado ao lançamento', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 50000, remaining_cents: 950000, paid_installments: 5, active: true }, error: null });
    render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={transactions} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    expect(within(section).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(within(section).getByRole('button', { name: /Abater R\$\s?500,00 de Empréstimo Caixa/ }));
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', {
      p_debt_id: 'd1', p_amount_cents: 50000, p_counts_installment: true, p_paid_on: '2026-12-10',
      p_source: 'extrato', p_transaction_id: 't1', p_note: '',
    }));
    await waitFor(() => expect(screen.queryByTestId('dividas-sugestoes')).toBeNull());
    expect(toast.success).toHaveBeenCalledWith('Abatido de Empréstimo Caixa.');
  });

  it('dívida com juros: abate só a amortização e anota a parcela paga', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 42000, remaining_cents: 958000, paid_installments: 5, active: true }, error: null });
    // saldo R$ 10.000,00 a 2% a.m. em 20 parcelas: parcela ≈ R$ 611,57; juros do mês R$ 200,00
    const comJuros = { ...consignado, interestRate: 0.02 };
    const parcela = [tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 62000 as Centavos })];
    render(<DebtImportSuggestions uid="u1" debts={[comJuros]} transactions={parcela} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    expect(within(section).getByText(/Abate R\$\s?420,00 do saldo/)).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: /Abater R\$\s?620,00 de Empréstimo Caixa/ }));
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', expect.objectContaining({
      p_amount_cents: 42000, p_counts_installment: true, p_transaction_id: 't1',
      p_note: expect.stringMatching(/Parcela paga de R\$\s?620,00/),
    })));
  });

  it('pagamento menor que a parcela entra como parcial, sem contar parcela', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 10000, remaining_cents: 990000, paid_installments: 4, active: true }, error: null });
    const pouco = [tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 10000 as Centavos })];
    render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={pouco} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    expect(within(section).getByText(/pagamento parcial, sem contar parcela/)).toBeTruthy();
    fireEvent.click(within(section).getByRole('button', { name: /Abater R\$\s?100,00/ }));
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', expect.objectContaining({
      p_amount_cents: 10000, p_counts_installment: false,
    })));
  });

  it('dois abates na mesma dívida esperam o saldo novo chegar', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 50000, remaining_cents: 950000, paid_installments: 5, active: true }, error: null });
    const two = [
      tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24' }),
      tx({ id: 't2', description: 'PARC EMPRESTIMO CAIXA 06/24', date: '2026-12-11' }),
    ];
    const { rerender } = render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={two} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    const [first] = within(section).getAllByRole('button', { name: /Abater R\$/ });
    fireEvent.click(first!);
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(1));
    // a lista de dívidas ainda não trouxe o saldo novo: o outro abate espera
    expect(within(section).getByRole('button', { name: /Abater R\$/ })).toBeDisabled();
    rerender(<DebtImportSuggestions uid="u1" debts={[{ ...consignado, remainingCents: 950000 as Centavos, paidInstallments: 5 }]} transactions={two} />);
    await waitFor(() => expect(within(screen.getByTestId('dividas-sugestoes')).getByRole('button', { name: /Abater R\$/ })).toBeEnabled());
  });

  it('saldo novo confirmado libera a dívida; mudança posterior (desfazer) não trava de novo', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 50000, remaining_cents: 950000, paid_installments: 5, active: true }, error: null });
    const two = [
      tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24' }),
      tx({ id: 't2', description: 'PARC EMPRESTIMO CAIXA 06/24', date: '2026-12-11' }),
    ];
    const { rerender } = render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={two} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    fireEvent.click(within(section).getAllByRole('button', { name: /Abater R\$/ })[0]!);
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledTimes(1));
    rerender(<DebtImportSuggestions uid="u1" debts={[{ ...consignado, remainingCents: 950000 as Centavos, paidInstallments: 5 }]} transactions={two} />);
    // depois um desfazer devolve o saldo: a sugestão continua utilizável
    rerender(<DebtImportSuggestions uid="u1" debts={[{ ...consignado, remainingCents: 1000000 as Centavos, paidInstallments: 4 }]} transactions={two} />);
    await waitFor(() => expect(within(screen.getByTestId('dividas-sugestoes')).getAllByRole('button', { name: /Abater R\$/ })[0]).toBeEnabled());
  });

  it('escolha de outra dívida que deixou de existir volta para a sugerida', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p1', applied_cents: 50000, remaining_cents: 950000, paid_installments: 5, active: true }, error: null });
    const outra = debt({ id: 'd3', name: 'Crédito Caixa', creditor: 'Caixa Econômica' });
    const um = [tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24' })];
    const { rerender } = render(<DebtImportSuggestions uid="u1" debts={[consignado, outra]} transactions={um} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    const select = within(section).getByRole('combobox');
    const other = Array.from((select as HTMLSelectElement).options).find(o => o.value !== (select as HTMLSelectElement).value)!.value;
    fireEvent.change(select, { target: { value: other } });
    // a dívida escolhida some (quitada ou apagada)
    const restante = other === 'd1' ? outra : consignado;
    rerender(<DebtImportSuggestions uid="u1" debts={[restante]} transactions={um} />);
    const btn = within(screen.getByTestId('dividas-sugestoes')).getByRole('button', { name: /Abater R\$/ });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', expect.objectContaining({ p_debt_id: restante.id })));
  });

  it('parcial em dívida com juros não tem um toque: pede abater à mão', async () => {
    const pouco = [tx({ id: 't1', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 31000 as Centavos })];
    render(<DebtImportSuggestions uid="u1" debts={[{ ...consignado, interestRate: 0.02 }]} transactions={pouco} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    expect(within(section).getByText(/use Abater pagamento na dívida/)).toBeTruthy();
    expect(within(section).queryByRole('button', { name: /Abater R\$/ })).toBeNull();
  });

  it('dívida com juros: só o pagamento mais antigo pode ser abatido primeiro', async () => {
    const comJuros = { ...consignado, interestRate: 0.02 };
    const dois = [
      tx({ id: 'novo', description: 'PARC EMPRESTIMO CAIXA 06/24', value_cents: 70000 as Centavos, date: '2026-12-12' }),
      tx({ id: 'velho', description: 'PARC EMPRESTIMO CAIXA 05/24', value_cents: 62000 as Centavos, date: '2026-11-12' }),
    ];
    render(<DebtImportSuggestions uid="u1" debts={[comJuros]} transactions={dois} />);
    const section = await screen.findByTestId('dividas-sugestoes');
    expect(within(section).getByRole('button', { name: /Abater R\$\s?700,00/ })).toBeDisabled();
    expect(within(section).getByRole('button', { name: /Abater R\$\s?620,00/ })).toBeEnabled();
    expect(within(section).getByText(/Abata antes o pagamento mais antigo/)).toBeTruthy();
  });

  it('lê em páginas os lançamentos já abatidos', async () => {
    const ids = (n: number, start: number) => Array.from({ length: n }, (_, i) => ({ transaction_id: `x${start + i}` }));
    sb.limit
      .mockResolvedValueOnce({ data: ids(1000, 0), error: null })
      .mockResolvedValueOnce({ data: [...ids(2, 1000), { transaction_id: 't-ligado' }], error: null });
    const all = await listLinkedTransactionIds();
    expect(all.size).toBe(1003);
    expect(all.has('t-ligado')).toBe(true);
    expect(sb.limit).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it('Ignorar some com a sugestão e lembra na próxima visita', async () => {
    const { unmount } = render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={transactions} />);
    fireEvent.click(within(await screen.findByTestId('dividas-sugestoes')).getByRole('button', { name: 'Ignorar' }));
    expect(screen.queryByTestId('dividas-sugestoes')).toBeNull();
    expect(sb.rpc).not.toHaveBeenCalled();
    unmount();
    render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={transactions} />);
    await waitFor(() => expect(sb.limit).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('dividas-sugestoes')).toBeNull();
  });

  it('se não dá para ler o que já foi abatido, não sugere nada (evita abater duas vezes)', async () => {
    sb.limit.mockResolvedValue({ data: null, error: { code: 'XX' } });
    render(<DebtImportSuggestions uid="u1" debts={[consignado]} transactions={transactions} />);
    await waitFor(() => expect(sb.limit).toHaveBeenCalled());
    expect(screen.queryByTestId('dividas-sugestoes')).toBeNull();
  });
});
