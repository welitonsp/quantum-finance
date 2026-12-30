import { describe, expect, it } from 'vitest';
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { projectCardInvoices } from './cardProjection';
import { cardCommitment, openInstallments, parseInstallment, upcomingInvoices } from './cardInstallments';

let n = 0;
/** Linha de fatura importada; fechamento dia 29. */
const row = (description: string, cents: number, date: string, over: Partial<Transaction> = {}) => ({
  id: `t${++n}`, cardId: 'c', description, value_cents: cents, date, type: 'saida', source: 'pdf', category: 'Eletrônicos', schemaVersion: 2, ...over,
}) as Transaction;
const run = (transactions: Transaction[], todayISO = '2026-12-30') => openInstallments({ cardId: 'c', closingDay: 29, transactions, todayISO });
const brief = (transactions: Transaction[], todayISO?: string) =>
  run(transactions, todayISO).map(o => [o.store, o.due.map(d => d.index), o.remainingCents]);

describe('parseInstallment', () => {
  it.each([
    ['LOJA SOL 04/10', { store: 'LOJA SOL', index: 4, count: 10 }],
    ['Loja Sol - Parcela 3/12', { store: 'Loja Sol', index: 3, count: 12 }],
    ['Loja Sol (2/6)', { store: 'Loja Sol', index: 2, count: 6 }],
  ])('%s', (text, expected) => { expect(parseInstallment(text)).toEqual(expected); });
  it.each(['LOJA SOL', 'LOJA 24/12', '04/10', 'LOJA 01/01', 'LOJA 0/3'])('%s não é parcela', text => {
    expect(parseInstallment(text)).toBeNull();
  });
});

describe('openInstallments', () => {
  it('da parcela 04/10 na última fatura saem as seis que faltam, a primeira na fatura aberta', () => {
    const [item] = run([row('LOJA SOL 04/10', 59_990, '2026-12-11')]);
    expect(item).toMatchObject({ store: 'LOJA SOL', count: 10, billedIndex: 4, remainingCents: 359_940, recorded: false });
    expect(item!.due[0]).toEqual({ competencia: '2026-12', index: 5, cents: 59_990 });
    expect(item!.due[5]).toEqual({ competencia: '2027-05', index: 10, cents: 59_990 });
  });

  it('importar a fatura seguinte avança a compra em vez de somar outra vez', () => {
    expect(brief([
      row('LOJA SOL 01/03', 10_001, '2026-11-11'), row('LOJA SOL 02/03', 10_000, '2026-12-11'),
    ])).toEqual([['LOJA SOL', [3], 10_000]]);
  });

  it('parcela que já entrou na fatura aberta não é prevista de novo', () => {
    expect(brief([
      row('LOJA SOL 01/03', 10_000, '2026-12-11'), row('LOJA SOL 02/03', 10_000, '2026-12-30'),
    ])).toEqual([['LOJA SOL', [3], 10_000]]);
  });

  it('compra que sumiu da fatura importada foi quitada ou cancelada', () => {
    expect(brief([row('LOJA SOL 01/03', 10_000, '2026-11-11'), row('MERCADO LUA', 5_000, '2026-12-11')])).toEqual([]);
  });

  it('fatura fechada sem importação não encerra a compra nem conta a parcela que já passou', () => {
    expect(brief([
      row('LOJA SOL 01/04', 10_000, '2026-11-11'), row('PADARIA', 500, '2026-12-11', { source: 'manual' }),
    ])).toEqual([['LOJA SOL', [3, 4], 20_000]]);
  });

  it('todas as parcelas adiantadas na mesma fatura não deixam nada por vir', () => {
    expect(brief([
      row('INGRESSO 02/03', 4_438, '2026-12-03'), row('INGRESSO 01/03', 4_438, '2026-12-03'), row('INGRESSO 03/03', 4_438, '2026-12-03'),
    ])).toEqual([]);
  });

  it('duas compras iguais, começadas em meses diferentes, seguem separadas', () => {
    expect(brief([
      row('LOJA SOL 01/04', 10_000, '2026-11-11'), row('LOJA SOL 02/04', 10_000, '2026-11-11'),
      row('LOJA SOL 02/04', 10_000, '2026-12-11'), row('LOJA SOL 03/04', 10_000, '2026-12-11'),
    ], '2026-12-30').map(x => x[1])).toEqual([[3, 4], [4]]);
  });

  it('parcelamento lançado no app entra na lista sem ser previsto; estorno, excluído e outro cartão ficam fora', () => {
    const group = (index: number, date: string) => row('Sofá', 30_000, date, { source: 'manual', installmentGroupId: 'g', installmentIndex: index, installmentCount: 3 });
    const txs = [
      group(1, '2026-12-10'), group(2, '2027-01-10'), group(3, '2027-02-10'),
      row('ESTORNO LOJA 01/09', 100, '2026-12-11', { type: 'entrada' }),
      row('LOJA 01/09', 100, '2026-12-11', { deletedAt: '2026-12-12' }),
      row('LOJA 01/09', 100, '2026-12-11', { cardId: 'x' }),
    ];
    // A parcela 2 cai na janela aberta (29/12 a 28/01): só a 3 é de fatura seguinte.
    expect(run(txs)).toEqual([expect.objectContaining({ store: 'Sofá', recorded: true, remainingCents: 30_000 })]);
  });
});

describe('cardCommitment', () => {
  it('soma fatura fechada, lançado, previsto e parcelas gravadas uma única vez', () => {
    const txs = [
      row('LOJA SOL 01/03', 10_000, '2026-12-11'),
      row('PADARIA', 700, '2026-12-30'),
      row('Sofá', 30_000, '2027-02-10', { source: 'manual', installmentGroupId: 'g', installmentIndex: 2, installmentCount: 2 }),
    ];
    const projection = projectCardInvoices({ cardId: 'c', closingDay: 29, dueDay: 5, limitCents: 100_000 as Centavos, transactions: txs, referenceDateISO: '2026-12-30' });
    expect(cardCommitment(projection, 100_000 as Centavos, run(txs))).toEqual({
      plannedCurrentCents: 10_000,
      futureInvoices: [{ competencia: '2027-01', netCents: 40_000 }],
      committedFutureCents: 40_000,
      openTotalCents: 10_000 + 700 + 10_000 + 40_000,
      effectiveAvailableCents: 100_000 - 60_700,
    });
    expect(upcomingInvoices({ id: 'c', closingDay: 29, dueDay: 5 }, txs, '2026-12-30')).toEqual([
      { competencia: '2026-11', dueDateISO: '2027-01-05', status: 'fechada', launchedCents: 10_000, plannedCents: 0, totalCents: 10_000 },
      { competencia: '2026-12', dueDateISO: '2027-02-05', status: 'aberta', launchedCents: 700, plannedCents: 10_000, totalCents: 10_700 },
      { competencia: '2027-01', dueDateISO: '2027-03-05', status: 'futura', launchedCents: 30_000, plannedCents: 10_000, totalCents: 40_000 },
    ]);
  });
});
