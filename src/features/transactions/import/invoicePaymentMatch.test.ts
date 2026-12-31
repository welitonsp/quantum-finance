import { describe, it, expect } from 'vitest';
import {
  detectInvoicePayments, looksLikeInvoicePayment, listImportInvoiceTargets, applyConfirmedInvoiceTarget, autoInvoiceLink,
} from './invoicePaymentMatch';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

const itau = { id: 'c-itau', name: 'Itaú Platinum', closingDay: 5, dueDay: 12, limit: 500000, active: true };
const nubank = { id: 'c-nu', name: 'Nubank', closingDay: 25, dueDay: 2, limit: 300000, active: true };

function compra(cardId: string, date: string, cents: number): Transaction {
  return {
    id: `t-${cardId}-${date}-${cents}`, description: 'Compra', value_cents: cents as Centavos,
    type: 'saida', category: 'Lazer', date, cardId, schemaVersion: 2,
  } as unknown as Transaction;
}

function linha(id: string, description: string, date: string, cents: number, type: 'saida' | 'entrada' = 'saida') {
  return { id, description, date, value_cents: cents as Centavos, type };
}

describe('looksLikeInvoicePayment', () => {
  it('reconhece as descrições comuns dos bancos', () => {
    for (const d of ['PAGTO FATURA ITAU CARD', 'Pagamento de fatura', 'PGTO CARTAO NUBANK',
                     'INT PAG FAT CARTAO', 'Pag Fatura Cartão Crédito',
                     'ITAU BLACK 3110 4286', 'INT MC BLACK', 'ITAU VISA 0512 1163']) {
      expect(looksLikeInvoicePayment(d)).toBe(true);
    }
  });
  it('ignora compras, estorno e cashback', () => {
    for (const d of ['SUPERMERCADO PAGUE MENOS', 'Uber *Trip', 'ESTORNO FATURA', 'Cashback cartão',
                     'PIX ENVIADO MARIA', 'LOJA BLACK FRIDAY', 'PIX ITAU 0512', 'ITAU SEGUROS']) {
      expect(looksLikeInvoicePayment(d)).toBe(false);
    }
  });
});

describe('confirmação da fatura do extrato', () => {
  const december = compra(itau.id, '2026-12-10', 5000);
  const november = compra(itau.id, '2026-11-15', 20000);
  const october = compra(itau.id, '2026-10-15', 10000);
  const targets = listImportInvoiceTargets('2026-12-29', [itau], [december, november, october]);
  const payment: ReturnType<typeof linha> & Pick<Transaction, 'cardId' | 'paidInvoiceMonth'> =
    linha('pag', 'PAGTO FATURA', '2026-12-29', 10000);

  it('não cria vínculo sem escolher e preserva a competência de um ciclo antigo', () => {
    expect(applyConfirmedInvoiceTarget(payment, '', targets)).toBe(payment);
    const selected = targets.find(target => target.competencia === '2026-10')!;
    expect(selected.closingDateISO).toBe('2026-11-05');
    expect(applyConfirmedInvoiceTarget(payment, selected.key, targets)).toMatchObject({
      cardId: itau.id,
      paidInvoiceMonth: '2026-10',
      value_cents: 10000,
    });
  });

  it('rejeita opção que não é mais elegível, sem cair na fatura mais recente', () => {
    expect(() => applyConfirmedInvoiceTarget(payment, targets[0]!.key, [])).toThrow('selecionada mudou');
  });
});

describe('detectInvoicePayments', () => {
  const existentes = [
    compra('c-itau', '2026-02-10', 120000),
    compra('c-itau', '2026-02-20', 30000),
    compra('c-nu', '2026-03-01', 80000),
  ];

  it('sem cartão cadastrado não sugere nada', () => {
    expect(detectInvoicePayments([linha('1', 'PAGTO FATURA', '2026-03-12', 150000)], [], existentes)).toEqual([]);
  });

  it('com um cartão só, sugere ele', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-12', 99)], [itau], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-itau' }]);
  });

  it('com dois cartões, escolhe pelo valor da fatura fechada', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-12', 150000)], [nubank, itau], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-itau' }]);
  });

  it('com dois cartões, escolhe pelo nome na descrição', () => {
    const r = detectInvoicePayments([linha('1', 'PGTO CARTAO NUBANK', '2026-03-30', 1)], [itau, nubank], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-nu' }]);
  });

  it('com dois cartões e nada indicando, deixa a escolha para a pessoa', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-30', 1)], [itau, nubank], existentes);
    expect(r).toEqual([{ txId: '1', cardId: null }]);
  });

  it('ignora entradas e lançamentos que não são fatura', () => {
    const r = detectInvoicePayments([
      linha('1', 'ESTORNO FATURA', '2026-03-12', 100, 'entrada'),
      linha('2', 'Mercado', '2026-03-12', 100),
    ], [itau], existentes);
    expect(r).toEqual([]);
  });
});

describe('autoInvoiceLink — baixa da fatura pelo extrato', () => {
  // Personnalité: fecha 29, vence 5. Fatura que fechou em 29/12 = competência 2026-11.
  const personalite = { id: 'c-pers', name: 'PERSONALITE', closingDay: 29, dueDay: 5, limit: 11889700, active: true };
  const compras = [
    compra(personalite.id, '2026-12-01', 400000),
    compra(personalite.id, '2026-12-20', 206042),
  ];
  const pagamento: ReturnType<typeof linha> & Pick<Transaction, 'cardId' | 'paidInvoiceMonth'> =
    linha('pag', 'FATURA PAGA Personnalite', '2026-12-30', 606042);
  const targets = listImportInvoiceTargets(pagamento.date, [personalite], compras);

  it('reconhece o nome com letra dobrada e liga sozinho quando o valor bate', () => {
    const [sug] = detectInvoicePayments([pagamento], [personalite, itau], compras);
    expect(sug).toEqual({ txId: 'pag', cardId: 'c-pers' });
    const auto = autoInvoiceLink(pagamento, sug!, targets, [personalite, itau]);
    expect(auto?.kind).toBe('exact');
    const linked = applyConfirmedInvoiceTarget(pagamento, auto!.key, targets);
    expect(linked).toMatchObject({ cardId: 'c-pers', paidInvoiceMonth: '2026-11' });
  });

  it('pagamento parcial liga à fatura fechada e mostra a diferença', () => {
    const parcial = linha('pag', 'FATURA PAGA Personnalite', '2026-12-30', 300000);
    const auto = autoInvoiceLink(parcial, { txId: 'pag', cardId: 'c-pers' }, targets, [personalite]);
    expect(auto).toMatchObject({ kind: 'different', invoiceCents: 606042 });
  });

  it('valor diferente sem o nome do cartão não liga (conta de luz com "FATURA")', () => {
    const luz = linha('pag', 'PAGAMENTO FATURA ENERGIA', '2026-12-30', 30000);
    expect(autoInvoiceLink(luz, { txId: 'pag', cardId: 'c-pers' }, targets, [personalite])).toBeNull();
  });

  it('não liga ao cartão do valor quando a descrição nomeia outro cartão', () => {
    const nuCompra = [compra(nubank.id, '2026-11-20', 20000), compra(itau.id, '2026-11-10', 10000)];
    const pag = linha('p', 'PGTO CARTAO NUBANK', '2026-12-08', 10000);
    const t = listImportInvoiceTargets(pag.date, [itau, nubank], nuCompra);
    const [sug] = detectInvoicePayments([pag], [itau, nubank], nuCompra);
    expect(autoInvoiceLink(pag, sug!, t, [itau, nubank])).toBeNull();
  });

  it('sem cartão certo e valor que não bate, não liga', () => {
    const parcial = linha('pag', 'PAGAMENTO FATURA', '2026-12-30', 300000);
    expect(autoInvoiceLink(parcial, { txId: 'pag', cardId: null }, targets)).toBeNull();
  });

  it('duas faturas com o mesmo valor: deixa a pessoa escolher', () => {
    const iguais = [compra(itau.id, '2026-11-15', 5000), compra(itau.id, '2026-12-07', 5000)];
    const pag = linha('p', 'PAGTO FATURA', '2026-12-08', 5000);
    const t = listImportInvoiceTargets(pag.date, [itau], iguais);
    expect(t.filter(x => x.netCents === 5000).length).toBeGreaterThan(1);
    expect(autoInvoiceLink(pag, { txId: 'p', cardId: itau.id }, t)).toBeNull();
  });

  it('não liga a fatura antiga só porque o valor coincide', () => {
    const antiga = [compra(personalite.id, '2026-06-10', 606042)];
    const t = listImportInvoiceTargets(pagamento.date, [personalite], antiga);
    expect(t).toHaveLength(1);
    expect(autoInvoiceLink(pagamento, { txId: 'pag', cardId: 'c-pers' }, t)).toBeNull();
  });
});

describe('autoInvoiceLink — dúvidas entre cartões', () => {
  it('pagamento genérico com valor igual em dois cartões não liga', () => {
    const compras = [compra(itau.id, '2026-11-10', 10000), compra(nubank.id, '2026-12-01', 10000)];
    const pag = linha('p', 'PAGAMENTO FATURA', '2026-12-08', 10000);
    const t = listImportInvoiceTargets(pag.date, [itau, nubank], compras);
    expect(autoInvoiceLink(pag, { txId: 'p', cardId: itau.id }, t, [itau, nubank])).toBeNull();
  });

  it('nome que cabe em dois cartões (Itaú Black e Itaú Platinum) não liga', () => {
    const black = { id: 'c-black', name: 'Itaú Black', closingDay: 5, dueDay: 12, limit: 500000, active: true };
    const compras = [compra(itau.id, '2026-11-10', 10000)];
    const pag = linha('p', 'FATURA ITAU BLACK', '2026-12-08', 10000);
    const t = listImportInvoiceTargets(pag.date, [itau, black], compras);
    expect(autoInvoiceLink(pag, { txId: 'p', cardId: itau.id }, t, [itau, black])).toBeNull();
  });
});
