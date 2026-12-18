import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSearch, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { ModuleSection, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import type { Debt } from '../../hooks/useDebts';
import type { Transaction } from '../../shared/types/transaction';
import { findDebtPaymentCandidates, importPaymentPlan, type DebtPaymentCandidate } from './debtPaymentMatch';
import { DebtPaymentError, paidOnLabel, registerDebtPayment } from './debtPayments';

/**
 * Dívidas · lote D — pagamentos achados nos lançamentos importados.
 * Lista o que parece parcela de uma dívida; um toque abate (com o lançamento
 * ligado, para não abater duas vezes). "Ignorar" some com a sugestão.
 */

const MAX_DISMISSED = 500;

function dismissedKey(uid: string): string {
  return `qf:dividas:sugestoes-ignoradas:${uid}`;
}

export function readDismissed(uid: string): Set<string> {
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

const LINKED_PAGE = 1000;

/** Lançamentos que já abateram uma dívida (abatimentos não desfeitos), lidos em páginas. */
export async function listLinkedTransactionIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += LINKED_PAGE) {
    const { data, error } = await getSupabase()
      .from('debt_payments')
      .select('transaction_id')
      .not('transaction_id', 'is', null)
      .is('undone_at', null)
      .order('id', { ascending: true })
      .range(from, from + LINKED_PAGE - 1);
    if (error) {
      logSanitizedFirebaseError('debt_load', error);
      throw new Error('Não foi possível ler os pagamentos já abatidos.');
    }
    const page = (data ?? []) as { transaction_id: string | null }[];
    for (const r of page) if (typeof r.transaction_id === 'string') ids.add(r.transaction_id);
    if (page.length < LINKED_PAGE) break;
  }
  return ids;
}

export default function DebtImportSuggestions({ uid, debts, transactions }: {
  uid: string;
  debts: readonly Debt[];
  transactions: readonly Transaction[];
}) {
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

  const abate = async (c: DebtPaymentCandidate) => {
    const debtId = selectedDebtId(c);
    const debt = debtById.get(debtId);
    if (!debt || savingId !== null || isAwaiting(debt) || hasOlderPending(c, debt)) return;
    const { abatedCents: abated, countsInstallment, needsManual } = importPaymentPlan(c.amountCents, debt);
    if (abated <= 0 || needsManual) return;
    setSavingId(c.transactionId);
    try {
      const result = await registerDebtPayment(uid, {
        debtId,
        amountCents: abated,
        countsInstallment,
        paidOn: c.dateISO,
        source: c.source,
        transactionId: c.transactionId,
        note: abated === c.amountCents ? '' : `Parcela paga de ${formatBRL(c.amountCents)}; abate só a parte que amortiza`,
      });
      setAwaitingBalance(prev => ({ ...prev, [debtId]: result.remainingCents }));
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

  if (candidates.length === 0) return null;

  return (
    <ModuleSection
      title="Pagamentos encontrados nas importações"
      description="Lançamentos que parecem parcela de uma dívida. Confira e abata com um toque."
      icon={FileSearch}
      testId="dividas-sugestoes"
    >
      <ul className="space-y-2">
        {candidates.map(c => {
          const options = [c.debtId, ...c.alternativeDebtIds];
          const selected = selectedDebtId(c);
          const saving = savingId === c.transactionId;
          const selectedDebt = debtById.get(selected);
          const plan = selectedDebt ? importPaymentPlan(c.amountCents, selectedDebt) : null;
          const abated = plan?.abatedCents ?? 0;
          return (
            <li key={c.transactionId} className="rounded-xl border border-quantum-border p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-quantum-fg truncate">{c.description}</p>
                <p className="text-xs text-quantum-fgMuted">
                  {paidOnLabel(c.dateISO)} · <span className="text-quantum-fg font-semibold">{formatBRL(c.amountCents)}</span>
                  {options.length === 1 && <> · {debtById.get(c.debtId)?.name}</>}
                </p>
                {selectedDebt && !plan?.needsManual && hasOlderPending(c, selectedDebt) && (
                  <p className="text-xs text-quantum-fgMuted">
                    Abata antes o pagamento mais antigo desta dívida (os juros seguem a ordem dos meses)
                  </p>
                )}
                {plan?.needsManual && (
                  <p className="text-xs text-quantum-fgMuted">
                    Menor que a parcela de uma dívida com juros: use Abater pagamento na dívida e informe quanto foi para o saldo
                  </p>
                )}
                {plan && !plan.countsInstallment && !plan.needsManual && (
                  <p className="text-xs text-quantum-fgMuted">
                    Menor que a parcela: abate {formatBRL(abated)} como pagamento parcial, sem contar parcela
                  </p>
                )}
                {plan?.countsInstallment && abated > 0 && abated !== c.amountCents && (
                  <p className="text-xs text-quantum-fgMuted">
                    Abate {formatBRL(abated)} do saldo; o resto da parcela são juros
                  </p>
                )}
                {options.length > 1 && (
                  <label className="text-xs text-quantum-fgMuted flex items-center gap-2 mt-1">
                    Dívida
                    <select
                      value={selected}
                      onChange={e => setChoice(prev => ({ ...prev, [c.transactionId]: e.target.value }))}
                      className="bg-quantum-bg border border-quantum-border rounded-lg px-2 py-1 text-xs text-quantum-fg"
                    >
                      {options.map(id => <option key={id} value={id}>{debtById.get(id)?.name ?? id}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => dismiss(c.transactionId)}
                  disabled={saving}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg disabled:opacity-50"
                >
                  Ignorar
                </button>
                {!plan?.needsManual && <button
                  type="button"
                  onClick={() => void abate(c)}
                  disabled={savingId !== null || (selectedDebt ? isAwaiting(selectedDebt) || hasOlderPending(c, selectedDebt) : true)}
                  aria-label={`Abater ${formatBRL(c.amountCents)} de ${debtById.get(selected)?.name ?? 'dívida'}`}
                  className={`${moduleSecondaryButton} disabled:opacity-50`}
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                  Abater
                </button>}
              </div>
            </li>
          );
        })}
      </ul>
    </ModuleSection>
  );
}
