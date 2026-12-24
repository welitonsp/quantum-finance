import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { ParsedTransaction } from './importTypes';
import { planBatch, reviewInvoice, rowsToSave, type BatchFile } from './batchInvoices';

const card = { id: 'c1', closingDay: 28, dueDay: 5 };
let seq = 0;
const row = (description: string, cents: number, date: string, type: 'saida' | 'entrada' = 'saida') => ({
  id: `r${seq++}`, description, value_cents: cents, type, category: 'Importado', date,
  source: 'pdf', account: 'cartao_credito', schemaVersion: 2,
}) as unknown as ParsedTransaction;

function invoiceFile(key: string, dueDateISO: string | null, rows: ParsedTransaction[], totalCents?: number): BatchFile {
  const sumCents = rows.reduce((sum, tx) => sum + (tx.type === 'entrada' ? -1 : 1) * tx.value_cents!, 0);
  const total = totalCents ?? sumCents;
  return {
    key, file: new File(['x'], `${key}.pdf`), rows, problem: null,
    summary: {
      bank: 'itau', dueDateISO, totalCents: total, sumCents, matchesTotal: total === sumCents,
      checkedAgainstCents: total, rowCount: rows.length, futureInstallmentsSkipped: 0,
    },
  };
}
const saved = (tx: ParsedTransaction, id: string, extra: Partial<Transaction> = {}) =>
  ({ ...tx, id, cardId: 'c1', ...extra }) as Transaction;

const jan = () => invoiceFile('jan', '2026-01-05', [row('MERCADO', 10_000, '2025-12-10'), row('ESTORNO LOJA', 2_000, '2025-12-12', 'entrada')]);
const fev = () => invoiceFile('fev', '2026-02-05', [row('FARMACIA', 3_000, '2026-01-10')]);

describe('planBatch', () => {
  it('põe cada fatura na própria competência, da mais antiga para a mais nova', () => {
    const { ready, held } = planBatch([fev(), jan()], card);
    expect(ready.map(i => [i.key, i.competencia])).toEqual([['jan', '2025-11'], ['fev', '2025-12']]);
    expect(ready[0]!.rows.every(tx => tx.cardId === 'c1')).toBe(true);
    expect(held).toEqual([]);
  });

  it('segura só a fatura que não bate com o total; as outras seguem', () => {
    const { ready, held } = planBatch([jan(), invoiceFile('fev', '2026-02-05', [row('FARMACIA', 3_000, '2026-01-10')], 9_999)], card);
    expect(ready.map(i => i.key)).toEqual(['jan']);
    expect(held.map(h => [h.key, h.reason])).toEqual([['fev', 'total_mismatch']]);
  });

  it('segura quando uma entrada sairia da gravação e a soma deixaria de fechar', () => {
    const file = invoiceFile('jan', '2026-01-05', [row('MERCADO', 10_000, '2025-12-10'), row('PAGAMENTO EFETUADO', 500, '2025-12-12', 'entrada')]);
    expect(planBatch([file], card).held.map(h => h.reason)).toEqual(['total_mismatch']);
  });

  it('segura arquivo sem vencimento, sem resumo de fatura, com senha ou ilegível', () => {
    const blank = { file: new File(['x'], 'x.pdf'), rows: [], summary: null };
    const { ready, held } = planBatch([
      invoiceFile('sem-data', null, [row('A', 1, '2026-01-10')]),
      { ...blank, key: 'ofx', problem: null }, { ...blank, key: 'senha', problem: 'locked' }, { ...blank, key: 'ruim', problem: 'unreadable' },
    ], card);
    expect(ready).toEqual([]);
    expect(held.map(h => h.reason)).toEqual(['no_due_date', 'not_invoice', 'locked', 'unreadable']);
  });

  it('usa uma vez só a fatura escolhida em dobro', () => {
    const { ready, held } = planBatch([jan(), { ...jan(), key: 'copia' }], card);
    expect(ready.map(i => i.key)).toEqual(['jan']);
    expect(held.map(h => [h.key, h.reason])).toEqual([['copia', 'repeated']]);
  });

  it('não escolhe entre duas faturas diferentes do mesmo mês', () => {
    const other = invoiceFile('outra', '2026-01-10', [row('POSTO', 7_000, '2025-12-15')]);
    const { ready, held } = planBatch([jan(), other], card);
    expect(ready).toEqual([]);
    expect(held.map(h => h.reason)).toEqual(['same_due_date', 'same_due_date']);
  });
});

describe('reviewInvoice', () => {
  const plan = (file: BatchFile) => planBatch([file], card).ready[0]!;
  const off = { restoreDeleted: false, includeManualMatches: false };

  it('reimportar a fatura inteira não traz nada novo', () => {
    const invoice = plan(jan());
    const review = reviewInvoice(invoice, 'c1', invoice.rows.map((tx, i) => saved(tx, `db${i}`)));
    expect(rowsToSave(review, off)).toEqual([]);
    expect(review).toMatchObject({ alreadySaved: 2, missingRepeats: 0 });
  });

  it('leva as duas compras iguais e distingue cada uma na gravação', () => {
    const invoice = plan(invoiceFile('jan', '2026-01-05', [row('CAFE', 500, '2025-12-10'), row('CAFE', 500, '2025-12-10')]));
    const rows = rowsToSave(reviewInvoice(invoice, 'c1', []), off);
    expect(rows.map(tx => tx._importOccurrence)).toEqual([undefined, 2]);
  });

  it('avisa quando o app tem menos linhas iguais do que a fatura', () => {
    const invoice = plan(invoiceFile('jan', '2026-01-05', [row('CAFE', 500, '2025-12-10'), row('CAFE', 500, '2025-12-10')]));
    const review = reviewInvoice(invoice, 'c1', [saved(invoice.rows[0]!, 'db0')]);
    expect(review).toMatchObject({ alreadySaved: 1, missingRepeats: 1 });
  });

  it('deixa de fora o que foi excluído, até a pessoa pedir de volta', () => {
    const invoice = plan(jan());
    const review = reviewInvoice(invoice, 'c1', [saved(invoice.rows[0]!, 'db0', { isDeleted: true })]);
    expect(review.deletedBefore.map(tx => tx.description)).toEqual(['MERCADO']);
    expect(rowsToSave(review, off).map(tx => tx.description)).toEqual(['ESTORNO LOJA']);
    expect(rowsToSave(review, { ...off, restoreDeleted: true })).toHaveLength(2);
  });

  it('segura a linha parecida com lançamento manual, uma por lançamento', () => {
    const invoice = plan(invoiceFile('jan', '2026-01-05', [row('POSTO A', 5_000, '2025-12-10'), row('POSTO B', 5_000, '2025-12-11')]));
    const review = reviewInvoice(invoice, 'c1', [saved(invoice.rows[0]!, 'mao', { source: 'manual', description: 'Gasolina', date: '2025-12-09' })]);
    expect(rowsToSave(review, off).map(tx => tx.description)).toEqual(['POSTO B']);
    expect(rowsToSave(review, { ...off, includeManualMatches: true })).toHaveLength(2);
  });
});
