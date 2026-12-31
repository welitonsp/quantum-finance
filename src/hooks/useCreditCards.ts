import { useCallback, useMemo } from 'react';
import { fromCentavos } from '../shared/schemas/financialSchemas';
import { transactionRepo } from '../shared/services/transactionRepo';
import { projectCardInvoices } from '../lib/cardProjection';
import { cardCommitment, openInstallments } from '../lib/cardInstallments';

import type { CreditCard, CreditCardWithMetrics, CardMetrics, Transaction } from '../shared/types/transaction';
import type { MoneyInput, Centavos } from '../shared/types/money';
import { useCreditCardStoreSupabase } from './supabase/useCreditCardsSupabase';

const localYMD = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function calcCardMetrics(card: CreditCard, transactions: Transaction[]): CardMetrics {
  const hoje     = new Date();
  const diaHoje  = hoje.getDate();

  const limitCents = (card.limit ?? 0) as Centavos;
  const projection = projectCardInvoices({
    cardId: card.id,
    closingDay: card.closingDay,
    limitCents,
    transactions,
    referenceDateISO: localYMD(hoje),
    dueDay: card.dueDay,
  });
  const commitment = cardCommitment(projection, limitCents, openInstallments({
    cardId: card.id, closingDay: card.closingDay, transactions, todayISO: localYMD(hoje),
  }));
  const faturaCents = projection.currentInvoiceCents;
  const faturaAtual = fromCentavos(faturaCents);

  const limitVal       = fromCentavos(limitCents);
  const disponivelCents = Math.max(limitCents - faturaCents, 0) as Centavos;
  const disponivel     = fromCentavos(disponivelCents);
  const compromisso    = limitCents > 0 ? Math.min((faturaCents / limitCents) * 100, 100) : 0;

  let daysUntilDue = card.dueDay - diaHoje;
  if (daysUntilDue <= 0) {
    const diasNoMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
    daysUntilDue = diasNoMes - diaHoje + card.dueDay;
  }

  return {
    limitVal,
    faturaAtual,
    faturaCents,
    limitCents,
    disponivelCents,
    disponivel,
    compromisso,
    daysUntilDue,
    isOverLimit: faturaAtual > limitVal,
    alertLevel:  compromisso >= 90 ? 'critical' : compromisso >= 70 ? 'warning' : 'safe',
    ...commitment,
    closedInvoiceCents: projection.closedInvoiceCents,
    closedDueDateISO: projection.closedInvoiceCents > 0 ? projection.closedDueDateISO : null,
    invoicePaymentOptions: projection.invoicePaymentOptions,
  };
}

interface UseCreditCardsReturn {
  cards: CreditCardWithMetrics[];
  /** Soma das faturas a pagar (fechada ainda não vencida + aberta), líquidas, de todos os cartões, em centavos. */
  totalFaturaCents: import('../shared/types/money').Centavos;
  /** Faturas a pagar mais as parcelas já compradas das próximas faturas. */
  totalOwedCents: import('../shared/types/money').Centavos;
  loading: boolean;
  readyForEstimates: boolean;
  addCard: (data: CreditCardWriteInput) => Promise<string>;
  updateCard: (id: string, data: CreditCardUpdateInput) => Promise<void>;
  removeCard: (id: string) => Promise<void>;
  /** Registra o pagamento da fatura de um cartão a partir de uma conta bancária. */
  payInvoice: (cardId: string, amountCents: Centavos, fromAccountId: string, invoiceMonth: string) => Promise<void>;
  linkInvoicePayment: (cardId: string, payment: Transaction, invoiceMonth: string) => Promise<void>;
  unlinkInvoicePayment: (payment: Transaction) => Promise<void>;
}

export type CreditCardWriteInput = Omit<CreditCard, 'id' | 'limit'> & {
  limit: MoneyInput;
};

export type CreditCardUpdateInput = Partial<Omit<CreditCard, 'limit'>> & {
  limit?: MoneyInput;
};

/** Camada de armazenamento dos cartões. */
export interface CreditCardStore {
  cards: CreditCard[];
  loading: boolean;
  readyForEstimates: boolean;
  addCard: (data: CreditCardWriteInput) => Promise<string>;
  updateCard: (id: string, data: CreditCardUpdateInput) => Promise<void>;
  removeCard: (id: string) => Promise<void>;
}

const useCreditCardStore: (uid: string) => CreditCardStore =
  useCreditCardStoreSupabase;

export function useCreditCards(uid: string, transactions: Transaction[] = []): UseCreditCardsReturn {
  const { cards, loading, readyForEstimates, addCard, updateCard, removeCard } = useCreditCardStore(uid);

  const cardsWithMetrics = useMemo((): CreditCardWithMetrics[] => {
    return cards.map(card => ({ ...card, metrics: calcCardMetrics(card, transactions) }));
  }, [cards, transactions]);

  const payInvoice = useCallback(async (
    cardId: string,
    amountCents: Centavos,
    fromAccountId: string,
    invoiceMonth: string,
  ): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || !fromAccountId) {
      throw new Error('Escolha a conta de origem e informe um valor válido.');
    }

    const card = cards.find(c => c.id === cardId);
    if (!card) throw new Error('Cartão indisponível.');
    const hoje = new Date();
    const projection = projectCardInvoices({
      cardId,
      closingDay: card.closingDay,
      limitCents: card.limit as Centavos,
      transactions,
      referenceDateISO: localYMD(hoje),
      dueDay: card.dueDay,
    });
    const target = projection.invoicePaymentOptions.find(option => option.competencia === invoiceMonth);
    // Não troca a competência nem grava o valor exibido se o saldo mudou.
    if (!target || target.netCents !== amountCents) {
      throw new Error('O saldo da fatura mudou. Confira os valores antes de continuar.');
    }

    await transactionRepo.createManualTransactionWithHistory(uid, {
      description:      `Pagamento fatura ${card.name}`,
      value_cents:      amountCents,
      type:             'saida',
      category:         'Outros',
      date:             localYMD(hoje),
      source:           'manual',
      cardId,
      accountId:        fromAccountId,
      paidInvoiceMonth: invoiceMonth,
      isRecurring:      false,
    });
  }, [uid, cards, transactions]);

  // Só liga: valor, data e conta do lançamento não mudam, então o saldo é o mesmo.
  const linkInvoicePayment = useCallback(async (
    cardId: string,
    payment: Transaction,
    invoiceMonth: string,
  ): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    if (!cards.some(c => c.id === cardId)) throw new Error('Cartão indisponível.');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(invoiceMonth)) throw new Error('Fatura inválida.');
    if (payment.cardId || payment.paidInvoiceMonth !== undefined) throw new Error('O pagamento já está ligado a um cartão.');
    await transactionRepo.updateTransactionWithHistory(uid, payment.id, { cardId, paidInvoiceMonth: invoiceMonth }, {
      before: {},
      after: { cardId },
      changedFields: ['cardId', 'paidInvoiceMonth'],
      origin: 'manual',
    });
  }, [uid, cards]);

  // Desfaz o vínculo: o lançamento volta a ser só uma saída da conta (valor,
  // data e conta iguais), e a fatura volta a aparecer sem esse pagamento.
  const unlinkInvoicePayment = useCallback(async (payment: Transaction): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    if (!payment.accountId || payment.paidInvoiceMonth === undefined) throw new Error('Este pagamento não saiu de uma conta.');
    await transactionRepo.updateTransactionWithHistory(uid, payment.id, { cardId: null, paidInvoiceMonth: null }, {
      before: { cardId: payment.cardId },
      after: {},
      changedFields: ['cardId', 'paidInvoiceMonth'],
      origin: 'manual',
    });
  }, [uid]);

  const totalFaturaCents = useMemo(
    () => cardsWithMetrics.reduce(
      // fatura fechada a pagar + fatura aberta: tudo o que ainda vai sair da conta
      (sum, c) => (sum + (c.metrics.closedInvoiceCents ?? 0) + c.metrics.faturaCents) as import('../shared/types/money').Centavos,
      0 as import('../shared/types/money').Centavos,
    ),
    [cardsWithMetrics],
  );

  // Tudo o que já foi comprado no cartão, com as parcelas das próximas faturas. É o que
  // se deve de verdade, e por isso é o passivo do patrimônio (a mesma soma de Dívidas).
  const totalOwedCents = useMemo(
    () => cardsWithMetrics.reduce((sum, c) => sum + Math.max(0, c.metrics.openTotalCents), 0) as import('../shared/types/money').Centavos,
    [cardsWithMetrics],
  );

  return { cards: cardsWithMetrics, totalFaturaCents, totalOwedCents, loading, readyForEstimates, addCard, updateCard, removeCard, payInvoice, linkInvoicePayment, unlinkInvoicePayment };
}
