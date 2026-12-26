import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { ParsedTransaction } from './importTypes';
import {
  competenciaForDueDate,
  cardIdFromTarget, cardTarget, dateInsideInvoice, guessInvoiceCompetencia, invoiceOptions,
  isCardStatementPayment, looksLikeCardStatement, prepareCardStatementRows,
} from './cardStatementImport';
import { invoiceCompetenciaForDate } from '../../../lib/cardProjection';

const row = (id: string, over: Partial<ParsedTransaction>): ParsedTransaction => ({
  id, description: `Compra ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-12-01', source: 'pdf', account: 'cartao_credito', ...over,
}) as ParsedTransaction;

// PERSONALITE: fecha 29, vence 10. Fatura de dezembro (vence 10/12) = competência 2026-10, compras de 29/10 a 28/11.
const card = { id: 'personalite', closingDay: 29, dueDay: 10 };

describe('destino cartão no seletor', () => {
  it('codifica e lê o id do cartão', () => {
    expect(cardIdFromTarget(cardTarget('abc'))).toBe('abc');
    expect(cardIdFromTarget('conta-1')).toBeNull();
    expect(cardIdFromTarget('card:')).toBeNull();
  });

  it('reconhece a fatura pelo leitor de PDF', () => {
    expect(looksLikeCardStatement([row('a', {}), row('b', {})])).toBe(true);
    expect(looksLikeCardStatement([row('a', {}), row('b', { account: 'conta_corrente' })])).toBe(false);
    expect(looksLikeCardStatement([])).toBe(false);
  });
});

describe('prepareCardStatementRows', () => {
  it('compra vai para o cartão, sem conta, e o pagamento da fatura fica de fora', () => {
    const { rows, skippedPayments } = prepareCardStatementRows([
      row('mercado', { date: '2026-11-10', accountId: 'conta' }),
      row('pagamento', { type: 'entrada', description: 'PAGAMENTO EFETUADO', date: '2026-11-30' }),
      row('estorno', { type: 'entrada', description: 'ESTORNO LOJA X', date: '2026-11-12' }),
    ], card, '2026-10');
    expect(skippedPayments).toBe(1);
    expect(rows.map(r => r.id)).toEqual(['mercado', 'estorno']);
    expect(rows.every(r => r.cardId === 'personalite' && r.accountId === undefined)).toBe(true);
    expect(rows[1]!.type).toBe('entrada');
  });

  it('parcela com a data da compra original cai na fatura escolhida, no mesmo dia', () => {
    const { rows, movedToInvoice } = prepareCardStatementRows([
      row('parcela', { description: 'LOJA 03/10', date: '2026-05-12' }),
      row('normal', { date: '2026-11-05' }),
    ], card, '2026-10');
    expect(rows[0]!.date).toBe('2026-11-12');
    expect(rows[1]!.date).toBe('2026-11-05');
    expect(movedToInvoice).toBe(1);
    expect(rows.every(r => invoiceCompetenciaForDate(r.date!, 29) === '2026-10')).toBe(true);
  });

  it('dia que não cabe no mês de destino vai para o começo da janela', () => {
    // Fecha 30: competência 2027-01 vai de 30/01 a 29/02... fevereiro só tem 28 dias.
    expect(invoiceCompetenciaForDate(dateInsideInvoice('2026-08-31', '2027-01', 30), 30)).toBe('2027-01');
  });
});

describe('fatura que fechou antes do dia cadastrado', () => {
  // Cartão fecha dia 29; a fatura 2026-02 vai de 28/02 a 28/03.
  const dates = (rows: ParsedTransaction[], comp = '2026-02') =>
    prepareCardStatementRows(rows, card, comp).rows.map(r => r.date);

  it('compra à vista vai até a borda da janela, sem pular um mês', () => {
    expect(dates([row('a', { date: '2026-02-27' }), row('b', { date: '2026-03-29' })]))
      .toEqual(['2026-02-28', '2026-03-28']);
  });

  it('parcela e estorno seguem andando de mês em mês', () => {
    expect(dates([
      row('p', { date: '2026-02-27', description: 'LOJA 02/03' }),
      row('e', { date: '2026-02-25', type: 'entrada', description: 'ESTORNO LOJA' }),
    ])).toEqual(['2026-03-27', '2026-03-25']);
  });

  it('data longe da janela não é empilhada na borda', () => {
    expect(dates([row('a', { date: '2026-02-10' })])).toEqual(['2026-03-10']);
  });
});

describe('escolha da fatura', () => {
  it('sugere a fatura com mais compras, não a das parcelas antigas', () => {
    expect(guessInvoiceCompetencia([
      row('p1', { date: '2026-05-12' }),
      row('a', { date: '2026-11-05' }),
      row('b', { date: '2026-11-20' }),
      row('pag', { type: 'entrada', description: 'PAGAMENTO', date: '2026-11-30' }),
    ], 29)).toBe('2026-10');
  });

  it('lista as faturas pelo vencimento', () => {
    const options = invoiceOptions(card, '2026-10');
    const dezembro = options.find(o => o.competencia === '2026-10')!;
    expect(dezembro.dueDateISO).toBe('2026-12-10');
    expect(dezembro.label).toBe('Fatura de dezembro/2026, vence 10/12/2026');
    expect(options[0]!.competencia).toBe('2026-12');
    expect(options).toHaveLength(15);
  });

  it('arquivo só de parcelas antigas ainda deixa escolher a fatura atual', () => {
    const rows = [row('p', { date: '2026-05-12' })];
    const guess = guessInvoiceCompetencia(rows, 29)!;
    expect(guess).toBe('2026-04');
    const options = invoiceOptions(card, guess, rows, '2026-12-19');
    expect(options[0]!.competencia).toBe('2027-01');
    expect(options.some(o => o.competencia === '2026-10')).toBe(true);
    expect(options[options.length - 1]!.competencia).toBe('2025-04');
  });

  it('entrada genérica é pagamento; estorno claro não é', () => {
    expect(isCardStatementPayment(row('x', { type: 'entrada', description: 'PAGTO DEB AUTOMATICO' }))).toBe(true);
    expect(isCardStatementPayment(row('x', { type: 'entrada', description: 'CREDITO' }))).toBe(true);
    expect(isCardStatementPayment(row('x', { type: 'entrada', description: 'ESTORNO NETFLIX' }))).toBe(false);
    expect(isCardStatementPayment(row('x', {}))).toBe(false);
  });
});

describe('histórico para conferir repetições no cartão', () => {
  it('compara só com as compras do cartão, sem pagamentos nem a conta', async () => {
    const { scopeImportHistory } = await import('./importConstants');
    const history = [
      { id: 'compra', cardId: 'personalite' },
      { id: 'pagamento', cardId: 'personalite', paidInvoiceMonth: '2026-10', accountId: 'conta' },
      { id: 'conta', accountId: 'conta' },
      { id: 'outro', cardId: 'outro' },
      { id: 'apagada', cardId: 'personalite', deletedAt: '2026-12-01' },
    ];
    expect(scopeImportHistory(history, cardTarget('personalite')).map(r => r.id)).toEqual(['compra']);
    expect(scopeImportHistory(history, cardTarget('personalite'), true).map(r => r.id)).toEqual(['compra', 'apagada']);
    expect(scopeImportHistory(history, 'conta').map(r => r.id)).toEqual(['pagamento', 'conta']);
  });
});

describe('chave da importação no banco', () => {
  it('a mesma compra em dois cartões não vira duplicata; com conta, a chave não muda', async () => {
    const { transactionImportIdentity } = await import('../../../shared/services/LedgerService');
    const base = {
      description: 'LOJA', descriptionLower: 'loja', value_cents: 1000 as Centavos, type: 'saida' as const,
      category: 'Outros', date: '2026-11-10', source: 'pdf' as const, schemaVersion: 2 as const,
      fitId: null, tags: [], isRecurring: false,
    };
    expect(transactionImportIdentity('u', { ...base, cardId: 'a' }))
      .not.toBe(transactionImportIdentity('u', { ...base, cardId: 'b' }));
    expect(transactionImportIdentity('u', { ...base, accountId: 'conta', cardId: 'a' }))
      .toBe(transactionImportIdentity('u', { ...base, accountId: 'conta' }));
  });
});

describe('competenciaForDueDate', () => {
  const card = { id: 'c1', closingDay: 29, dueDay: 10 };

  it('escolhe a fatura que vence no mês impresso no arquivo, mesmo com outro dia', () => {
    expect(competenciaForDueDate(card, '2026-11-05')).toBe('2026-09');
    expect(competenciaForDueDate(card, '2026-12-05')).toBe('2026-10');
    expect(competenciaForDueDate(card, '2027-01-05')).toBe('2026-11');
  });

  it('bate com o rótulo da lista de faturas', () => {
    const comp = competenciaForDueDate(card, '2026-11-05');
    const option = invoiceOptions(card, comp ?? '').find(o => o.competencia === comp);
    expect(option?.dueDateISO.slice(0, 7)).toBe('2026-11');
  });

  it('data inválida não escolhe nada', () => {
    expect(competenciaForDueDate(card, '05/11/2026')).toBeNull();
  });
});

describe('estorno da fatura Itaú', () => {
  it('entrada marcada como ESTORNO fica na fatura; não é tomada por pagamento', () => {
    const rows = [
      { id: 'a', date: '2026-10-20', description: 'ESTORNO LOJA X', value: 20, value_cents: 2000, type: 'entrada', category: 'Importado', schemaVersion: 2, source: 'pdf', account: 'cartao_credito' },
    ] as unknown as ParsedTransaction[];
    const out = prepareCardStatementRows(rows, { id: 'c1', closingDay: 29, dueDay: 10 }, '2026-09');
    expect(out.skippedPayments).toBe(0);
    expect(out.rows).toHaveLength(1);
  });
});
