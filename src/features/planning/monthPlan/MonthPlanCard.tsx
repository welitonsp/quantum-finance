// Cartão "Plano do mês" no topo do Planejamento. Sem plano: mostra a conta do
// mês típico e monta os limites com um toque (pelas médias ou repetindo o mês
// passado). Com plano: quanto ainda cabe, o que passou do limite e o gasto que
// ficou fora do plano. Só grava quando a pessoa toca em criar ou incluir.
import { useId, useMemo, useState } from 'react';
import { CalendarCheck, Check, Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import type { BudgetWriteData } from '../../../hooks/useBudgets';
import { fromCentavos } from '../../../shared/types/money';
import { formatCurrency } from '../../../utils/formatters';
import { parseBRLToCents } from '../../transactions/transactionGroupUtils';
import {
  ModuleSection, SummaryTile, SummaryTiles, modulePrimaryButton, moduleSecondaryButton,
} from '../../../shared/components/ui/ModuleLayout';
import { buildMonthPlan, shiftMonth, type PlanBudget, type PlanSuggestion } from './monthPlan';

/** Dias sem lançamento novo a partir dos quais o cartão avisa. */
const STALE_DAYS = 7;
const OUTSIDE_ROWS = 3;
const ALERT_ROWS = 3;
const CARRY_NAMES = 3;

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' });
}

function shortMonth(month: string): string {
  return monthName(month).slice(0, 3);
}

function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return d && m ? `${d}/${m}` : iso;
}

function centsToInput(cents: number): string {
  return fromCentavos(cents).toFixed(2).replace('.', ',');
}

function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.parse(`${fromISO}T12:00:00Z`);
  const b = Date.parse(`${toISO}T12:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

interface Props {
  transactions: readonly Transaction[];
  budgets: readonly PlanBudget[];
  loading?: boolean;
  /** Mês do plano (AAAA-MM). */
  month: string;
  /** Hoje (AAAA-MM-DD), para avisar quando os lançamentos estão atrasados. */
  todayISO: string;
  addBudget: (data: BudgetWriteData) => Promise<void>;
  updateBudget: (id: string, data: Partial<BudgetWriteData>) => Promise<void>;
}

interface Draft {
  include: boolean;
  value: string;
}

export default function MonthPlanCard({ transactions, budgets, loading = false, month, todayISO, addBudget, updateBudget }: Props) {
  const baseId = useId();
  const plan = useMemo(() => buildMonthPlan(transactions, budgets, month), [transactions, budgets, month]);

  const [building, setBuilding] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [busyCategory, setBusyCategory] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  if (loading) return null;

  const name = monthName(month);
  const prevName = monthName(shiftMonth(month, -1));
  const windowLabel = `${shortMonth(plan.lookback[0] ?? '')}–${shortMonth(plan.lookback[plan.lookback.length - 1] ?? '')}`;
  const hasPlan = plan.lines.length > 0;
  const stale = plan.lastEntryDate !== null && daysBetween(plan.lastEntryDate, todayISO) > STALE_DAYS;

  const draftOf = (s: PlanSuggestion): Draft => drafts[s.category] ?? { include: true, value: centsToInput(s.suggestedCents) };
  const draftCents = (s: PlanSuggestion): number | null => {
    const d = draftOf(s);
    if (!d.include) return 0;
    const cents = parseBRLToCents(d.value);
    return cents !== null && cents > 0 ? cents : null;
  };
  const invalidCount = building ? plan.suggestions.filter(s => draftCents(s) === null).length : 0;
  const chosen = plan.suggestions.filter(s => draftOf(s).include && draftCents(s) !== null);
  const draftTotal = chosen.reduce((sum, s) => sum + (draftCents(s) ?? 0), 0);
  const averageTotal = plan.suggestions.reduce((sum, s) => sum + s.avgCents, 0);
  const previousTotal = plan.previousBudgets.reduce((sum, b) => sum + b.targetAmountCents, 0);

  const setDraft = (category: string, next: Partial<Draft>, base: Draft) =>
    setDrafts(prev => ({ ...prev, [category]: { ...base, ...prev[category], ...next } }));

  const createMany = async (items: ReadonlyArray<{ category: string; cents: number; carryOver?: boolean }>, message: string) => {
    if (saving || items.length === 0) return;
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      // Uma por vez: se uma falhar, as anteriores ficam e a mensagem diz isso.
      let created = 0;
      for (const item of items) {
        await addBudget({
          category: item.category, targetAmount: fromCentavos(item.cents), month, period: 'monthly',
          ...(item.carryOver ? { carryOver: true } : {}),
        });
        created += 1;
      }
      setBuilding(false);
      setDrafts({});
      setDone(message.replace('{n}', plural(created, 'limite', 'limites')));
    } catch {
      setError('Não deu para criar todos os limites agora. Os que já aparecem abaixo ficaram; tente de novo para os outros.');
    } finally {
      setSaving(false);
    }
  };

  const createFromDrafts = () => createMany(
    chosen.map(s => ({ category: s.category, cents: draftCents(s) ?? 0 })),
    `Plano de ${name} criado com {n}.`,
  );

  const repeatPrevious = () => createMany(
    plan.previousBudgets.map(b => ({ category: b.category, cents: b.targetAmountCents, carryOver: b.carryOver === true })),
    `Plano de ${prevName} repetido em ${name}: {n}.`,
  );

  const offerTotal = plan.carryOffers.reduce((sum, o) => sum + o.cents, 0);
  const carryLeftovers = async () => {
    if (saving || busyCategory) return;
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      for (const offer of plan.carryOffers) await updateBudget(offer.id, { carryOver: true });
      setDone(`${brl(offerTotal)} que sobraram de ${prevName} entraram nos limites de ${name}.`);
    } catch {
      setError('Não deu para somar toda a sobra agora. O que já entrou ficou; tente de novo para o resto.');
    } finally {
      setSaving(false);
    }
  };

  const includeOutside = async (category: string, cents: number) => {
    if (busyCategory || saving) return;
    setBusyCategory(category);
    setError(null);
    setDone(null);
    try {
      await addBudget({ category, targetAmount: fromCentavos(cents), month, period: 'monthly' });
      setDone(`${category} entrou no plano com limite de ${brl(cents)}.`);
    } catch {
      setError(`Não deu para incluir ${category} agora. Tente de novo.`);
    } finally {
      setBusyCategory(null);
    }
  };

  const income = plan.typicalIncomeCents;
  const plannedOrAverage = hasPlan ? plan.plannedCents : building ? draftTotal : averageTotal;
  const surplus = income - plannedOrAverage;
  const alerts = plan.lines.filter(l => l.targetCents > 0 && l.spentCents >= l.targetCents * 0.8).slice(0, ALERT_ROWS);

  return (
    <ModuleSection
      testId="month-plan"
      icon={CalendarCheck}
      title={`Plano de ${name}`}
      description={hasPlan
        ? `${plural(plan.lines.length, 'categoria', 'categorias')} com limite. Médias de ${windowLabel}.`
        : `Você ainda não tem limites para ${name}. Monte com as médias de ${windowLabel}${plan.previousBudgets.length > 0 ? ' ou repita o mês passado' : ''}.`}
    >
      {done && (
        <p role="status" className="flex items-start gap-2 rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2 text-sm text-quantum-fg">
          <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />
          <span>{done} Você pode mudar ou apagar cada limite em Orçamentos por categoria.</span>
        </p>
      )}
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      {hasPlan ? (
        <SummaryTiles columns={3} testId="month-plan-tiles">
          <SummaryTile label="Planejado" value={brl(plan.plannedCents)} mono
            hint={plan.carriedCents > 0 ? `+ ${brl(plan.carriedCents)} de ${prevName}`
              : income > 0 ? `Renda típica ${brl(income)}` : undefined} />
          <SummaryTile label="Gasto no plano" value={brl(plan.spentInPlanCents)} mono
            tone={plan.spentInPlanCents > plan.plannedCents + plan.carriedCents ? 'red' : 'default'} />
          <SummaryTile label="Ainda cabe" value={brl(plan.leftCents)} mono wideOnMobile
            tone={plan.leftCents > 0 ? 'green' : 'amber'}
            hint={income > 0 ? `Sobra prevista ${brl(surplus)}` : undefined} />
        </SummaryTiles>
      ) : (
        <SummaryTiles columns={3} testId="month-plan-tiles">
          <SummaryTile label="Renda de um mês típico" value={brl(income)} mono hint={`Mediana de ${windowLabel}`} />
          <SummaryTile label={building ? 'Total do plano' : 'Gasto médio por mês'} value={brl(plannedOrAverage)} mono />
          <SummaryTile label="Sobra prevista" value={brl(surplus)} mono wideOnMobile
            tone={surplus >= 0 ? 'green' : 'red'}
            hint={surplus < 0 ? 'Gasta mais do que entra' : undefined} />
        </SummaryTiles>
      )}

      {stale && plan.lastEntryDate && (
        <p className="text-xs text-amber-400" data-testid="month-plan-stale">
          O gasto conta os lançamentos até {shortDate(plan.lastEntryDate)}. Importe o extrato para o plano ficar em dia.
        </p>
      )}

      {!hasPlan && !building && (
        <div className="flex flex-wrap gap-2">
          {plan.previousBudgets.length > 0 && (
            <button type="button" onClick={() => void repeatPrevious()} disabled={saving}
              className={`${modulePrimaryButton} min-h-11 px-4 text-sm`}>
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              {saving ? 'Criando…' : `Repetir ${prevName} (${brl(previousTotal)})`}
            </button>
          )}
          {plan.suggestions.length > 0 && (
            <button type="button" onClick={() => setBuilding(true)} disabled={saving}
              className={`${plan.previousBudgets.length > 0 ? moduleSecondaryButton : modulePrimaryButton} min-h-11 px-4 text-sm`}>
              <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
              Montar com minhas médias
            </button>
          )}
        </div>
      )}

      {!hasPlan && building && (
        <div className="space-y-3" data-testid="month-plan-builder">
          <ul className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg">
            {plan.suggestions.map((s, index) => {
              const d = draftOf(s);
              const inputId = `${baseId}-valor-${index}`;
              const checkId = `${baseId}-incluir-${index}`;
              const invalid = d.include && draftCents(s) === null;
              return (
                <li key={s.category} className="flex items-center gap-3 px-3 py-2" data-testid="month-plan-row">
                  <input id={checkId} type="checkbox" checked={d.include}
                    onChange={e => setDraft(s.category, { include: e.target.checked }, d)}
                    className="h-5 w-5 shrink-0 accent-blue-500" />
                  <label htmlFor={checkId} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate text-sm font-medium text-quantum-fg">{s.category}</span>
                    <span className="block text-xs text-quantum-fgMuted">
                      média {brl(s.avgCents)} · {s.frequency === 'monthly' ? 'todo mês' : `${s.monthsWithSpend} de 3 meses`}
                    </span>
                  </label>
                  <label htmlFor={inputId} className="sr-only">Limite de {s.category}</label>
                  <div className="flex shrink-0 items-center gap-1">
                    <span aria-hidden="true" className="text-xs text-quantum-fgMuted">R$</span>
                    <input id={inputId} inputMode="decimal" value={d.value} disabled={!d.include}
                      aria-invalid={invalid}
                      onChange={e => setDraft(s.category, { value: e.target.value }, d)}
                      className={`min-h-11 w-28 rounded-lg border bg-quantum-card px-2 py-2 text-right font-mono text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50 disabled:opacity-50 ${invalid ? 'border-red-500' : 'border-quantum-border'}`} />
                  </div>
                </li>
              );
            })}
          </ul>
          {invalidCount > 0 && <p role="alert" className="text-xs text-red-400">Confira os valores em vermelho (ex.: 1.250,00).</p>}
          <p className="text-xs text-quantum-fgMuted">
            Os limites começam na média de {windowLabel}. “Às vezes” reparte o gasto que não vem todo mês.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void createFromDrafts()}
              disabled={saving || chosen.length === 0 || invalidCount > 0}
              className={`${modulePrimaryButton} min-h-11 px-4 text-sm`}>
              <Check aria-hidden="true" className="h-4 w-4" />
              {saving ? 'Criando…' : `Criar plano de ${name} (${plural(chosen.length, 'limite', 'limites')})`}
            </button>
            <button type="button" onClick={() => { setBuilding(false); setDrafts({}); }} disabled={saving}
              className={`${moduleSecondaryButton} min-h-11 px-4 text-sm`}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {hasPlan && plan.carryOffers.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2" data-testid="month-plan-carry">
          <p className="min-w-0 flex-1 basis-52 text-sm text-quantum-fg">
            Sobraram {brl(offerTotal)} de {prevName}
            <span className="block text-xs text-quantum-fgMuted">
              em {plan.carryOffers.slice(0, CARRY_NAMES).map(o => o.category).join(', ')}
              {plan.carryOffers.length > CARRY_NAMES && ` e mais ${plan.carryOffers.length - CARRY_NAMES}`}. Só entra se você quiser.
            </span>
          </p>
          <button type="button" onClick={() => void carryLeftovers()} disabled={saving || busyCategory !== null}
            className={`${moduleSecondaryButton} min-h-11 shrink-0 px-4 text-sm`}>
            <Plus aria-hidden="true" className="h-4 w-4" />
            {saving ? 'Somando…' : `Somar a ${name}`}
          </button>
        </div>
      )}

      {hasPlan && alerts.length > 0 && (
        <ul className="space-y-2" data-testid="month-plan-alerts">
          {alerts.map(l => {
            const pct = Math.min(100, Math.round((l.spentCents / l.targetCents) * 100));
            const over = l.spentCents > l.targetCents;
            return (
              <li key={l.category} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate text-quantum-fg">{l.category}</span>
                  <span className={`shrink-0 font-mono text-xs ${over ? 'text-red-400' : 'text-amber-400'}`}>
                    {over ? `passou ${brl(-l.leftCents)}` : `restam ${brl(l.leftCents)}`}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-quantum-bg" aria-hidden="true">
                  <div className={`h-full rounded-full ${over ? 'bg-red-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {hasPlan && plan.outside.length > 0 && (
        <div className="space-y-2" data-testid="month-plan-outside">
          <p className="text-xs text-quantum-fgMuted">
            Fora do plano: {brl(plan.outsideCents)} em {plural(plan.outside.length, 'categoria', 'categorias')} sem limite.
          </p>
          <ul className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg">
            {plan.outside.slice(0, OUTSIDE_ROWS).map(o => (
              <li key={o.category} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm text-quantum-fg">{o.category}</p>
                  <p className="text-xs text-quantum-fgMuted">gastou {brl(o.spentCents)} · limite sugerido {brl(o.suggestedCents)}</p>
                </div>
                <button type="button" onClick={() => void includeOutside(o.category, o.suggestedCents)}
                  disabled={busyCategory !== null || saving}
                  aria-label={`Incluir ${o.category} no plano com ${brl(o.suggestedCents)}`}
                  className={`${moduleSecondaryButton} min-h-11 shrink-0 px-3 text-sm`}>
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  {busyCategory === o.category ? 'Incluindo…' : 'Incluir'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </ModuleSection>
  );
}
