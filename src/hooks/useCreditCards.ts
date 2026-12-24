import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection, query, onSnapshot, addDoc, updateDoc, deleteDoc, doc, serverTimestamp
} from 'firebase/firestore';
import { db } from '../shared/api/firebase/index';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import { toCentavos, fromCentavos } from '../shared/schemas/financialSchemas';
import { transactionRepo } from '../shared/services/transactionRepo';
import { projectCardInvoices } from '../lib/cardProjection';

import type { CreditCard, CreditCardWithMetrics, CardMetrics, Transaction } from '../shared/types/transaction';
import type { MoneyInput, Centavos } from '../shared/types/money';
import { DATA_BACKEND } from '../shared/config/backend';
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
    committedFutureCents: projection.committedFutureCents,
    openTotalCents: projection.openTotalCents,
    effectiveAvailableCents: projection.effectiveAvailableCents,
    closedInvoiceCents: projection.closedInvoiceCents,
    closedDueDateISO: projection.closedInvoiceCents > 0 ? projection.closedDueDateISO : null,
    invoicePaymentOptions: projection.invoicePaymentOptions,
    futureInvoices: projection.futureInvoices.map(f => ({ competencia: f.competencia, netCents: f.netCents })),
  };
}

interface UseCreditCardsReturn {
  cards: CreditCardWithMetrics[];
  /** Soma das faturas a pagar (fechada ainda não vencida + aberta), líquidas, de todos os cartões, em centavos. */
  totalFaturaCents: import('../shared/types/money').Centavos;
  loading: boolean;
  readyForEstimates: boolean;
  addCard: (data: CreditCardWriteInput) => Promise<string>;
  updateCard: (id: string, data: CreditCardUpdateInput) => Promise<void>;
  removeCard: (id: string) => Promise<void>;
  /** Registra o pagamento da fatura de um cartão a partir de uma conta bancária. */
  payInvoice: (cardId: string, amountCents: Centavos, fromAccountId: string, invoiceMonth: string) => Promise<void>;
  linkInvoicePayment: (cardId: string, payment: Transaction, invoiceMonth: string) => Promise<void>;
}

export type CreditCardWriteInput = Omit<CreditCard, 'id' | 'limit'> & {
  limit: MoneyInput;
};

export type CreditCardUpdateInput = Partial<Omit<CreditCard, 'limit'>> & {
  limit?: MoneyInput;
};

/** Camada de armazenamento dos cartões (Firebase ou Supabase, escolhida no build). */
export interface CreditCardStore {
  cards: CreditCard[];
  loading: boolean;
  readyForEstimates: boolean;
  addCard: (data: CreditCardWriteInput) => Promise<string>;
  updateCard: (id: string, data: CreditCardUpdateInput) => Promise<void>;
  removeCard: (id: string) => Promise<void>;
}

function useCreditCardStoreFirebase(uid: string): CreditCardStore {
  const [cards, setCards]     = useState<CreditCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [readyUid, setReadyUid] = useState<string | null>(null);

  useEffect(() => {
    setReadyUid(null);
    if (!uid) { setCards([]); setLoading(false); return; }

    setLoading(true);
    const ref = collection(db, 'users', uid, 'creditCards');
    const q   = query(ref);

    const unsub = onSnapshot(q,
      (snap) => {
        const data: CreditCard[] = snap.docs.map(d => ({
          ...(d.data() as Omit<CreditCard, 'id'>),
          id:    d.id,
          limit: (d.data()['limit'] as number) ?? 0,
        }));
        data.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setCards(data);
        setReadyUid(uid);
        setLoading(false);
      },
      (err) => { logSanitizedFirebaseError('credit_cards_load', err); setReadyUid(null); setLoading(false); }
    );

    return () => unsub();
  }, [uid]);

  const addCard = useCallback(async (data: CreditCardWriteInput): Promise<string> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const ref = collection(db, 'users', uid, 'creditCards');
    const docRef = await addDoc(ref, {
      ...data,
      limit:     toCentavos(data.limit),
      active:    data.active ?? true,
      schemaVersion: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  }, [uid]);

  const updateCard = useCallback(async (id: string, data: CreditCardUpdateInput): Promise<void> => {
    if (!uid || !id) return;
    const payload: Record<string, unknown> = { ...data, updatedAt: serverTimestamp() };
    if (data.limit !== undefined) payload['limit'] = toCentavos(data.limit);
    payload['schemaVersion'] = 2;
    await updateDoc(doc(db, 'users', uid, 'creditCards', id), payload);
  }, [uid]);

  const removeCard = useCallback(async (id: string): Promise<void> => {
    if (!uid || !id) return;
    await deleteDoc(doc(db, 'users', uid, 'creditCards', id));
  }, [uid]);

  return { cards, loading, readyForEstimates: readyUid === uid, addCard, updateCard, removeCard };
}

const useCreditCardStore: (uid: string) => CreditCardStore =
  DATA_BACKEND === 'supabase' ? useCreditCardStoreSupabase : useCreditCardStoreFirebase;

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

  const totalFaturaCents = useMemo(
    () => cardsWithMetrics.reduce(
      // fatura fechada a pagar + fatura aberta: tudo o que ainda vai sair da conta
      (sum, c) => (sum + (c.metrics.closedInvoiceCents ?? 0) + c.metrics.faturaCents) as import('../shared/types/money').Centavos,
      0 as import('../shared/types/money').Centavos,
    ),
    [cardsWithMetrics],
  );

  return { cards: cardsWithMetrics, totalFaturaCents, loading, readyForEstimates, addCard, updateCard, removeCard, payInvoice, linkInvoicePayment };
}
