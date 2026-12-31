import { describe, expect, it } from 'vitest';
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { normalizeUpdatePayload } from '../shared/services/firestoreCore';
import { toTransactionColumns } from '../shared/services/supabase/transactionRepoSupabase';
import { linkableInvoicePayments, paymentForImportedInvoice } from './invoicePaymentLink';

const invoice = { netCents: 50_000 as Centavos, dueDateISO: '2026-07-05', closingDateISO: '2026-06-29', status: 'sem-pagamento' as const };
const tx = (id: string, over: Partial<Transaction> = {}) => ({
  id, description: 'ITAU BLACK 0000 0000', value_cents: 50_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-07-06', accountId: 'conta', ...over,
}) as Transaction;

describe('linkableInvoicePayments', () => {
  it('sugere a saída da conta com o valor exato perto do vencimento, a mais próxima primeiro', () => {
    expect(linkableInvoicePayments(invoice, [tx('longe', { date: '2026-06-30' }), tx('perto')]).map(t => t.id))
      .toEqual(['perto', 'longe']);
  });

  it('não sugere valor, data ou lançamento que não serve', () => {
    expect(linkableInvoicePayments(invoice, [
      tx('valor', { value_cents: 50_001 as Centavos }),
      tx('data', { date: '2026-08-05' }),
      tx('entrada', { type: 'entrada' }),
      tx('compra', { cardId: 'c' }),
      tx('ligado', { paidInvoiceMonth: '2026-04' }),
      tx('apagado', { deletedAt: '2026-07-07' as unknown as NonNullable<Transaction['deletedAt']> }),
      { ...tx('sem-conta'), accountId: undefined } as unknown as Transaction,
    ])).toEqual([]);
  });

  it('fatura aberta ou já paga não recebe sugestão', () => {
    expect(linkableInvoicePayments({ ...invoice, status: 'aberta' }, [tx('a')])).toEqual([]);
    expect(linkableInvoicePayments({ ...invoice, netCents: 0 as Centavos }, [tx('a')])).toEqual([]);
  });
});

describe('gravação do vínculo', () => {
  it('a atualização leva o cartão e a fatura', () => {
    expect(normalizeUpdatePayload({ cardId: 'c1', paidInvoiceMonth: '2026-05' })).toEqual({ cardId: 'c1', paidInvoiceMonth: '2026-05' });
    expect(() => normalizeUpdatePayload({ paidInvoiceMonth: 'maio' })).toThrow(/Atualização inválida/);
  });

  it('desfazer o vínculo leva cartão e fatura nulos até as colunas', () => {
    const payload = normalizeUpdatePayload({ cardId: null, paidInvoiceMonth: null });
    expect(payload).toEqual({ cardId: null, paidInvoiceMonth: null });
    expect(toTransactionColumns(payload)).toEqual({ card_id: null, paid_invoice_month: null });
  });
});

describe('paymentForImportedInvoice', () => {
  // Personnalité: fecha 29, vence 5. O extrato com "FATURA PAGA" entrou antes da fatura.
  const pago = tx('pago', { description: 'FATURA PAGA Personnalite', value_cents: 606_042 as Centavos, date: '2026-12-30' });
  const compras = [
    { ...tx('c1', { description: 'Mercado', value_cents: 400_000 as Centavos, date: '2026-12-01', cardId: 'pers' }), accountId: undefined } as unknown as Transaction,
    { ...tx('c2', { description: 'Posto', value_cents: 206_042 as Centavos, date: '2026-12-20', cardId: 'pers' }), accountId: undefined } as unknown as Transaction,
  ];
  const base = { cardId: 'pers', closingDay: 29, dueDay: 5, competencia: '2026-11', todayISO: '2026-12-31', paysThisCard: (d: string) => /FATURA/i.test(d) };

  it('acha o pagamento que já está na conta quando a fatura importada soma o mesmo valor', () => {
    expect(paymentForImportedInvoice({ ...base, existing: [pago], imported: compras })?.id).toBe('pago');
  });

  it('saída com o mesmo valor que não é pagamento de fatura (aluguel) não liga', () => {
    const aluguel = { ...pago, id: 'aluguel', description: 'ALUGUEL DEZEMBRO' } as Transaction;
    expect(paymentForImportedInvoice({ ...base, existing: [aluguel], imported: compras })).toBeNull();
  });

  it('valor diferente, fatura aberta ou dois candidatos: não liga sozinho', () => {
    expect(paymentForImportedInvoice({ ...base, existing: [pago], imported: compras.slice(0, 1) })).toBeNull();
    expect(paymentForImportedInvoice({ ...base, todayISO: '2026-12-20', existing: [pago], imported: compras })).toBeNull();
    expect(paymentForImportedInvoice({ ...base, existing: [pago, { ...pago, id: 'outro' }], imported: compras })).toBeNull();
  });
});
