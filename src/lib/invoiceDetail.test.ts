import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { invoicesWithPurchases, markInvoicesWithoutDetail } from './invoiceDetail';
import { isInvoicePayment } from '../utils/transactionUtils';
import { buildCardStatement } from './cardStatement';

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: `Lançamento ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-07-31', ...over,
}) as Transaction;

// PERSONALITE: fecha 29, vence 10. Pagamento de 31/07 quita a fatura 2026-06 (29/06 a 28/07).
const cards = [{ id: 'card', closingDay: 29 }];
const pagamento = tx('pag', { accountId: 'conta', cardId: 'card', paidInvoiceMonth: '2026-06', value_cents: 746_053 as Centavos, category: 'Contas da Casa' });

describe('markInvoicesWithoutDetail', () => {
  it('marca o pagamento de fatura sem nenhuma compra lançada, e ele volta a contar como gasto', () => {
    const [marked] = markInvoicesWithoutDetail([pagamento], cards);
    expect(marked!.invoiceWithoutDetail).toBe(true);
    expect(isInvoicePayment(marked!)).toBe(false);
  });

  it('com uma compra na janela da fatura, o pagamento é só quitação', () => {
    const compra = tx('compra', { cardId: 'card', date: '2026-07-10' }); // 29/06–28/07 → 2026-06
    const out = markInvoicesWithoutDetail([pagamento, compra], cards);
    expect(out[0]!.invoiceWithoutDetail).toBeUndefined();
    expect(isInvoicePayment(out[0]!)).toBe(true);
  });

  it('compra de outra fatura, apagada ou estorno não conta como detalhe', () => {
    const out = markInvoicesWithoutDetail([
      pagamento,
      tx('outraFatura', { cardId: 'card', date: '2026-07-29' }), // já é 2026-07
      tx('apagada', { cardId: 'card', date: '2026-07-10', deletedAt: '2026-07-11' }),
      tx('estorno', { cardId: 'card', date: '2026-07-10', type: 'entrada', description: 'ESTORNO LOJA' }),
    ], cards);
    expect(out[0]!.invoiceWithoutDetail).toBe(true);
  });

  it('cartão desconhecido fica como estava (pagamento fora do gasto)', () => {
    const [same] = markInvoicesWithoutDetail([pagamento], []);
    expect(same).toBe(pagamento);
    expect(isInvoicePayment(same!)).toBe(true);
  });

  it('devolve o mesmo array quando nada muda e tira a marca quando a compra chega', () => {
    const semPagamento = [tx('a', {})];
    expect(markInvoicesWithoutDetail(semPagamento, cards)).toBe(semPagamento);
    const marcado = markInvoicesWithoutDetail([pagamento], cards);
    expect(markInvoicesWithoutDetail(marcado, cards)).toBe(marcado);
    const comCompra = markInvoicesWithoutDetail([...marcado, tx('compra', { cardId: 'card', date: '2026-07-01' })], cards);
    expect(comCompra[0]!.invoiceWithoutDetail).toBeUndefined();
    expect('invoiceWithoutDetail' in comCompra[0]!).toBe(false);
  });

  it('fechamento 29 em fevereiro fecha no último dia do mês, igual à fatura do cartão', () => {
    const set = invoicesWithPurchases([tx('fev', { cardId: 'card', date: '2027-02-28' })], cards);
    expect([...set]).toEqual(['card|2027-02']);
  });

  it('a tela do cartão mostra a fatura como sem detalhe', () => {
    const [inv] = buildCardStatement({ cardId: 'card', closingDay: 29, dueDay: 10, todayISO: '2026-12-19', transactions: [pagamento] });
    expect(inv!.withoutDetail).toBe(true);
    expect(inv!.status).toBe('paga');
    expect(inv!.dueDateISO).toBe('2026-08-10');
  });
});
