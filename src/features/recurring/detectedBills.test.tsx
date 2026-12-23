import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import { billLabel, detectRecurringBills } from './detectedBills';
import DetectedBillsPanel from './DetectedBillsPanel';

// Dados fictícios.
let seq = 0;
const tx = (description: string, date: string, cents: number, extra: Partial<Transaction> = {}) => ({
  id: `t${++seq}`, description, date, value_cents: cents, type: 'saida', category: 'Moradia', ...extra,
}) as unknown as Transaction;

/** Mesma conta em vários meses: [AAAA-MM, dia, centavos]. */
const monthly = (description: string, rows: Array<[string, number, number]>, extra: Partial<Transaction> = {}) =>
  rows.map(([m, d, c]) => tx(description, `${m}-${String(d).padStart(2, '0')}`, c, extra));

const TODAY = '2026-12-23';
const water = monthly('DA AGUA CIDADE 0123', [['2026-07', 20, 15_000], ['2026-08', 20, 16_000], ['2026-09', 21, 15_500], ['2026-10', 20, 15_000], ['2026-11', 19, 15_800]]);
const phone = monthly('PIX QRS TELEFONE02 12', [['2026-08', 2, 9_000], ['2026-09', 2, 9_000], ['2026-10', 3, 9_000], ['2026-11', 2, 9_000], ['2026-12', 2, 12_000]], { category: 'Contas da Casa' });
const coverage = tx('PADARIA DIA 22', '2026-12-22', 500, { category: 'Alimentação' });

describe('detectRecurringBills', () => {
  it('acha contas mensais com dia e valor típicos', () => {
    const r = detectRecurringBills([...water, ...phone, coverage], TODAY);
    expect(r.bills.map(b => b.label)).toEqual(['PIX QRS TELEFONE', 'DA AGUA CIDADE']);
    const agua = r.bills.find(b => b.label === 'DA AGUA CIDADE')!;
    expect(agua.typicalDay).toBe(20);
    expect(agua.typicalCents).toBe(15_500);
    expect(agua.months).toBe(5);
  });

  it('marca o que já saiu no mês e o aumento de preço', () => {
    const r = detectRecurringBills([...water, ...phone, coverage], TODAY);
    const tel = r.bills.find(b => b.label === 'PIX QRS TELEFONE')!;
    expect(tel.status).toBe('paid');
    expect(tel.paidDate).toBe('2026-12-02');
    expect(tel.paidCents).toBe(12_000);
    expect(tel.increasePct).toBe(33);
    expect(r.paidCount).toBe(1);
    expect(r.pendingCents).toBe(15_500);
  });

  it('só diz "ainda não apareceu" quando os extratos passam do dia', () => {
    const late = detectRecurringBills([...water, tx('PADARIA', '2026-12-27', 500, { category: 'Alimentação' })], '2026-12-28');
    expect(late.bills[0]!.status).toBe('late');
    // Extratos só até o dia 10: a conta do dia 20 continua prevista.
    const early = detectRecurringBills([...water, tx('PADARIA', '2026-12-10', 500, { category: 'Alimentação' })], '2026-12-28');
    expect(early.bills[0]!.status).toBe('due');
    expect(early.coveredUntil).toBe('2026-12-10');
  });

  it('deixa de fora parcelas, compras frequentes, transferências e contas encerradas', () => {
    const parcelas = monthly('LOJA X 03/10', [['2026-08', 5, 10_000], ['2026-09', 5, 10_000], ['2026-10', 5, 10_000], ['2026-11', 5, 10_000]]);
    const mercado = ['2026-08', '2026-09', '2026-10', '2026-11'].flatMap(m =>
      [3, 10, 17].map(d => tx('MERCADO BAIRRO', `${m}-${String(d).padStart(2, '0')}`, 5_000, { category: 'Alimentação' })));
    const transf = monthly('TRANSF POUPANCA', [['2026-08', 1, 1_000], ['2026-09', 1, 1_000], ['2026-10', 1, 1_000], ['2026-11', 1, 1_000]], { type: 'transferencia' });
    const encerrada = monthly('ACADEMIA ANTIGA', [['2026-03', 10, 9_000], ['2026-04', 10, 9_000], ['2026-05', 10, 9_000], ['2026-06', 10, 9_000]]);
    const poucas = monthly('CONTA NOVA', [['2026-10', 8, 1_000], ['2026-11', 8, 1_000], ['2026-12', 8, 1_000]]);
    expect(detectRecurringBills([...parcelas, ...mercado, ...transf, ...encerrada, ...poucas], TODAY).bills).toEqual([]);
  });

  it('dia que varia muito só conta depois de 6 meses', () => {
    const solta = monthly('PIX SOLTO', [['2026-08', 1, 1_000], ['2026-09', 20, 1_000], ['2026-10', 5, 1_000], ['2026-11', 28, 1_000]]);
    expect(detectRecurringBills(solta, TODAY).bills).toEqual([]);
    const longa = monthly('PIX LONGO', [['2026-06', 1, 1_000], ['2026-07', 20, 1_000], ['2026-08', 5, 1_000], ['2026-09', 28, 1_000], ['2026-10', 12, 1_000], ['2026-11', 15, 1_000]]);
    expect(detectRecurringBills(longa, TODAY).bills).toHaveLength(1);
  });

  it('nome sem os números do banco', () => {
    expect(billLabel('PIX QRS CLARO02 12')).toBe('PIX QRS CLARO');
    expect(billLabel('DA EQU GOIAS 016378')).toBe('DA EQU GOIAS');
    expect(billLabel('123')).toBe('123');
  });
});

describe('DetectedBillsPanel', () => {
  beforeEach(() => localStorage.clear());

  it('não aparece sem contas repetidas', () => {
    render(<DetectedBillsPanel transactions={[coverage]} today={TODAY} />);
    expect(screen.queryByTestId('contas-detectadas')).not.toBeInTheDocument();
  });

  it('mostra o resumo, o calendário e a lista', () => {
    render(<DetectedBillsPanel transactions={[...water, ...phone, coverage]} today={TODAY} />);
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Calendário de dezembro')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dia 2: PIX QRS TELEFONE' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Dia 5' })).toBeDisabled();
    const list = screen.getByTestId('contas-detectadas-lista');
    expect(within(list).getByText(/Saiu 02\/12/)).toBeInTheDocument();
    expect(within(list).getByText('Subiu 33% em relação aos meses anteriores.')).toBeInTheDocument();
  });

  it('tocar num dia mostra só as contas dele', () => {
    render(<DetectedBillsPanel transactions={[...water, ...phone, coverage]} today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dia 20: DA AGUA CIDADE' }));
    const list = screen.getByTestId('contas-detectadas-lista');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByText(/Ver o mês todo/));
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  });

  it('"Não é conta" oculta e lembra neste aparelho', () => {
    const { unmount } = render(<DetectedBillsPanel transactions={[...water, ...phone, coverage]} today={TODAY} />);
    fireEvent.click(screen.getByRole('button', { name: 'DA AGUA CIDADE não é conta: ocultar' }));
    expect(screen.getByText('1 de 1')).toBeInTheDocument();
    unmount();
    render(<DetectedBillsPanel transactions={[...water, ...phone, coverage]} today={TODAY} />);
    expect(screen.queryByText('DA AGUA CIDADE')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver 1 oculta' }));
    expect(screen.getByText('DA AGUA CIDADE')).toBeInTheDocument();
  });

  it('avisa até onde vão os extratos', () => {
    render(<DetectedBillsPanel transactions={[...water, ...phone, coverage]} today={TODAY} />);
    expect(screen.getByText(/Os extratos vão até 22\/12/)).toBeInTheDocument();
  });
});
