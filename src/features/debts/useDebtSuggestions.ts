import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { Debt } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { Transaction } from '../../shared/types/transaction';
import { formatBRL } from '../../shared/types/money';
import { findDebtPaymentCandidates, importPaymentPlan, type DebtPaymentCandidate } from './debtPaymentMatch';
import { DebtPaymentError, listLinkedTransactionIds, registerDebtPayment } from './debtPayments';

const MAX_DISMISSED = 500;

function dismissedKey(uid: string): string {
  return `qf:dividas:sugestoes-ignoradas:${uid}`;
}

function readDismissed(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(dismissedKey(uid));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(uid: string, ids: Set<string>): void {
  try {
    const list = Array.from(ids).slice(-MAX_DISMISSED);
    window.localStorage.setItem(dismissedKey(uid), JSON.stringify(list));
  } catch {
    // sem armazenamento local: a sugestão volta na próxima visita, sem perda de dados
  }
}

/** Uma sugestão pronta para a tela: a dívida escolhida e o que o toque faria. */
export interface DebtSuggestion {
  candidate: DebtPaymentCandidate;
  /** Dívidas possíveis; mais de uma = a pessoa escolhe. */
  options: Debt[];
  debt: Debt;
  plan: ReturnType<typeof importPaymentPlan>;
  /** Há um pagamento mais antigo desta dívida para abater antes. */
  waitsOlder: boolean;
  canAbate: boolean;
}

/** Pagamentos de dívidas achados nos lançamentos, com abater e ignorar. */
export function useDebtSuggestions(uid: string, debts: readonly Debt[], transactions: readonly Transaction[]) {
  const [linked, setLinked] = useState<Set<string> | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => readDismissed(uid));
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  // Saldo que o banco devolveu no último abate de cada dívida. Até a lista de
  // dívidas trazer esse saldo, a dívida não aceita outro abate: o próximo
  // cálculo de juros precisa partir do saldo novo.
  const [awaitingBalance, setAwaitingBalance] = useState<Record<string, number>>({});

  // Relê quando as dívidas mudam (um abatimento desfeito volta a ser sugestão).
  useEffect(() => {
    let active = true;
    listLinkedTransactionIds()
      .then(ids => { if (active) setLinked(ids); })
      .catch(() => { if (active) setLinked(null); });
    return () => { active = false; };
  }, [debts]);

  const candidates = useMemo<DebtPaymentCandidate[]>(() => (linked === null ? [] : findDebtPaymentCandidates({
    debts,
    transactions,
    linkedTransactionIds: linked,
    dismissedTransactionIds: dismissed,
    todayISO: todayLocalISO(),
  })), [debts, transactions, linked, dismissed]);

  const debtById = useMemo(() => new Map(debts.map(d => [d.id, d])), [debts]);

  const dismiss = useCallback((txId: string) => {
    setDismissed(prev => {
      const next = new Set(prev);
      next.add(txId);
      saveDismissed(uid, next);
      return next;
    });
  }, [uid]);

  // Saldo esperado já chegou (ou a dívida sumiu): libera a dívida para novos abates.
  useEffect(() => {
    setAwaitingBalance(prev => {
      const ids = Object.keys(prev);
      if (ids.length === 0) return prev;
      const next = { ...prev };
      let changed = false;
      for (const id of ids) {
        const d = debts.find(x => x.id === id);
        if (!d || d.remainingCents === prev[id]) { delete next[id]; changed = true; }
      }
      return changed ? next : prev;
    });
  }, [debts]);

  // A escolha guardada só vale se ainda for uma das opções da sugestão (a dívida
  // escolhida pode ter sido quitada ou apagada); senão volta à sugerida.
  const selectedDebtId = (c: DebtPaymentCandidate): string => {
    const saved = choice[c.transactionId];
    return saved !== undefined && (saved === c.debtId || c.alternativeDebtIds.includes(saved)) ? saved : c.debtId;
  };

  // Dívida com juros: os juros de cada mês saem do saldo daquele mês, então os
  // pagamentos entram do mais antigo para o mais novo.
  const hasOlderPending = (c: DebtPaymentCandidate, debt: Debt): boolean =>
    debt.interestRate > 0 && candidates.some(o =>
      o.transactionId !== c.transactionId
      && selectedDebtId(o) === debt.id
      && (o.dateISO < c.dateISO || (o.dateISO === c.dateISO && o.transactionId < c.transactionId)));

  const isAwaiting = (debt: Debt): boolean => {
    const expected = awaitingBalance[debt.id];
    return expected !== undefined && debt.remainingCents !== expected;
  };

  const suggestions: DebtSuggestion[] = candidates.flatMap(candidate => {
    const debt = debtById.get(selectedDebtId(candidate));
    if (!debt) return [];
    const plan = importPaymentPlan(candidate.amountCents, debt);
    const waitsOlder = hasOlderPending(candidate, debt);
    return [{
      candidate, debt, plan, waitsOlder,
      options: [candidate.debtId, ...candidate.alternativeDebtIds].flatMap(id => debtById.get(id) ?? []),
      canAbate: savingId === null && !waitsOlder && !isAwaiting(debt) && !plan.needsManual && plan.abatedCents > 0,
    }];
  });

  const abate = async ({ candidate: c, debt, plan, canAbate }: DebtSuggestion) => {
    if (!canAbate) return;
    const { abatedCents, countsInstallment } = plan;
    setSavingId(c.transactionId);
    try {
      const result = await registerDebtPayment(uid, {
        debtId: debt.id,
        amountCents: abatedCents,
        countsInstallment,
        paidOn: c.dateISO,
        source: c.source,
        transactionId: c.transactionId,
        note: abatedCents === c.amountCents ? '' : `Parcela paga de ${formatBRL(c.amountCents)}; abate só a parte que amortiza`,
      });
      setAwaitingBalance(prev => ({ ...prev, [debt.id]: result.remainingCents }));
      setLinked(prev => new Set(prev ?? []).add(c.transactionId));
      toast.success(result.active ? `Abatido de ${debt.name}.` : `${debt.name} quitada!`);
    } catch (err) {
      if (err instanceof DebtPaymentError && err.code === 'duplicate') {
        setLinked(prev => new Set(prev ?? []).add(c.transactionId));
      }
      toast.error(err instanceof DebtPaymentError ? err.message : 'Não foi possível abater.');
    } finally {
      setSavingId(null);
    }
  };

  const choose = (transactionId: string, debtId: string) => setChoice(prev => ({ ...prev, [transactionId]: debtId }));

  return { suggestions, savingId, choose, dismiss, abate };
}
