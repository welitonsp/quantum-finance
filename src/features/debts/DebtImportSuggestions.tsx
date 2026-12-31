import { FileSearch, Loader2 } from 'lucide-react';
import type { Debt } from '../../hooks/useDebts';
import { ModuleSection, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { formatBRL } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { paidOnLabel } from './debtPayments';
import { useDebtSuggestions, type DebtSuggestion } from './useDebtSuggestions';

/**
 * Pagamentos achados nos lançamentos importados. Lista o que parece parcela de
 * uma dívida; um toque abate (com o lançamento ligado, para não abater duas
 * vezes). "Ignorar" some com a sugestão.
 */
export default function DebtImportSuggestions({ uid, debts, transactions }: {
  uid: string;
  debts: readonly Debt[];
  transactions: readonly Transaction[];
}) {
  const { suggestions, savingId, choose, dismiss, abate } = useDebtSuggestions(uid, debts, transactions);
  if (suggestions.length === 0) return null;

  return (
    <ModuleSection
      title="Pagamentos encontrados nas importações"
      description="Lançamentos que parecem parcela de uma dívida. Confira e abata com um toque."
      icon={FileSearch}
      testId="dividas-sugestoes"
    >
      <ul className="space-y-2">
        {suggestions.map(suggestion => {
          const { candidate: c, debt, options, plan, canAbate } = suggestion;
          const saving = savingId === c.transactionId;
          const note = suggestionNote(suggestion);
          return (
            <li key={c.transactionId} className="rounded-xl border border-quantum-border p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-quantum-fg truncate">{c.description}</p>
                <p className="text-xs text-quantum-fgMuted">
                  {paidOnLabel(c.dateISO)} · <span className="text-quantum-fg font-semibold">{formatBRL(c.amountCents)}</span>
                  {options.length === 1 && <> · {debt.name}</>}
                </p>
                {note.map(text => <p key={text} className="text-xs text-quantum-fgMuted">{text}</p>)}
                {options.length > 1 && (
                  <label className="text-xs text-quantum-fgMuted flex items-center gap-2 mt-1">
                    Dívida
                    <select
                      value={debt.id}
                      onChange={e => choose(c.transactionId, e.target.value)}
                      className="min-h-11 bg-quantum-bg border border-quantum-border rounded-lg px-2 py-1 text-xs text-quantum-fg"
                    >
                      {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => dismiss(c.transactionId)}
                  disabled={saving}
                  className="min-h-11 px-3 py-1.5 rounded-xl text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg disabled:opacity-50"
                >
                  Ignorar
                </button>
                {!plan.needsManual && (
                  <button
                    type="button"
                    onClick={() => void abate(suggestion)}
                    disabled={!canAbate}
                    aria-label={`Abater ${formatBRL(c.amountCents)} de ${debt.name}`}
                    className={moduleSecondaryButton}
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    Abater
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </ModuleSection>
  );
}

/** O que o toque vai fazer, quando não é abater o valor inteiro. */
function suggestionNote({ candidate, plan, waitsOlder }: DebtSuggestion): string[] {
  const { abatedCents, countsInstallment, needsManual } = plan;
  if (needsManual) return ['Menor que a parcela de uma dívida com juros: use Abater pagamento na dívida e informe quanto foi para o saldo'];
  const notes: string[] = [];
  if (waitsOlder) notes.push('Abata antes o pagamento mais antigo desta dívida (os juros seguem a ordem dos meses)');
  if (!countsInstallment) notes.push(`Menor que a parcela: abate ${formatBRL(abatedCents)} como pagamento parcial, sem contar parcela`);
  else if (abatedCents > 0 && abatedCents !== candidate.amountCents) notes.push(`Abate ${formatBRL(abatedCents)} do saldo; o resto da parcela são juros`);
  return notes;
}
