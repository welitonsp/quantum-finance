// "Contas que se repetem" em Contas a pagar: o app acha no histórico as contas
// que saem todo mês e mostra o mês num calendário, com o que já saiu e o que
// falta (Monarch: calendário de recorrências; Copilot: recorrências por nome,
// dia e valor). Só leitura: não cria despesa fixa nem lançamento.
import { useMemo, useState } from 'react';
import { BellRing, CalendarDays, Check, EyeOff, Undo2 } from 'lucide-react';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../utils/formatters';
import { todayLocalISO } from '../../shared/lib/txDate';
import { ModuleSection, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { billToTask, daysInMonth, detectRecurringBills, isBillTracked, type BillStatus, type DetectedBill } from './detectedBills';

const HIDDEN_KEY = 'quantum_hidden_bills';
const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const DOT: Record<BillStatus, string> = {
  paid: 'bg-green-400',
  due: 'bg-blue-400',
  late: 'bg-amber-400',
};

function readHidden(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

function writeHidden(keys: string[]): void {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(keys)); } catch { /* sem espaço: só não lembra */ }
}

function StatusText({ bill }: { bill: DetectedBill }) {
  if (bill.status === 'paid') {
    return <span className="text-green-400">Saiu {br(bill.paidDate!)} · {brl(bill.paidCents!)}</span>;
  }
  if (bill.status === 'late') return <span className="text-amber-400">Ainda não apareceu</span>;
  return <span className="text-quantum-fgMuted">Prevista</span>;
}

interface Props {
  transactions: readonly Transaction[];
  /** Data de hoje (AAAA-MM-DD); nos testes vem fixa. */
  today?: string;
  /** Contas e despesas fixas que já existem: a conta achada não aparece de novo para levar. */
  existingTasks?: ReadonlyArray<Pick<RecurringTask, 'description' | 'active'>>;
  /** Grava a conta em Contas a pagar (sem lançar sozinha) e devolve o id. */
  onTrack?: (task: Omit<RecurringTask, 'id'>) => Promise<string | undefined>;
  /** Desfaz a última conta levada. */
  onUntrack?: (id: string) => Promise<void>;
}

interface Tracked { bill: DetectedBill; id?: string; undone: boolean }

export default function DetectedBillsPanel({ transactions, today = todayLocalISO(), existingTasks = [], onTrack, onUntrack }: Props) {
  const result = useMemo(() => detectRecurringBills(transactions, today), [transactions, today]);
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const [showHidden, setShowHidden] = useState(false);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [last, setLast] = useState<Tracked | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = result.bills.filter(b => showHidden || !hidden.includes(b.key));
  if (result.bills.length === 0) return null;

  const month = result.month;
  const lastDay = daysInMonth(month);
  const dueDay = (b: DetectedBill) => Math.min(b.typicalDay, lastDay);
  const byDay = new Map<number, DetectedBill[]>();
  for (const bill of visible) {
    const day = bill.status === 'paid' && bill.paidDate ? +bill.paidDate.slice(8, 10) : dueDay(bill);
    byDay.set(day, [...(byDay.get(day) ?? []), bill]);
  }
  const firstWeekday = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1)).getUTCDay();
  const todayDay = +today.slice(8, 10);
  const monthName = MONTHS[+month.slice(5, 7) - 1] ?? month;

  const counted = visible;
  const typical = counted.reduce((sum, b) => sum + b.typicalCents, 0);
  const paid = counted.filter(b => b.status === 'paid');
  const pending = counted.filter(b => b.status !== 'paid').reduce((sum, b) => sum + b.typicalCents, 0);

  const list = selectedDay === null ? visible : (byDay.get(selectedDay) ?? []);
  const hiddenCount = result.bills.filter(b => hidden.includes(b.key)).length;

  const track = async (bill: DetectedBill) => {
    if (!onTrack || busyKey) return;
    setBusyKey(bill.key);
    setError(null);
    try {
      const id = await onTrack(billToTask(bill, today));
      setLast({ bill, ...(id ? { id } : {}), undone: false });
    } catch {
      setError('Não deu para cadastrar a conta agora. Nada foi gravado; tente de novo.');
    } finally {
      setBusyKey(null);
    }
  };

  const untrack = async () => {
    if (!last?.id || !onUntrack || busyKey) return;
    setBusyKey(last.bill.key);
    setError(null);
    try {
      await onUntrack(last.id);
      setLast({ ...last, undone: true });
    } catch {
      setError('Não deu para desfazer agora. Você pode excluir a conta na lista de cadastradas.');
    } finally {
      setBusyKey(null);
    }
  };

  const toggleHidden = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter(k => k !== key) : [...hidden, key];
    setHidden(next);
    writeHidden(next);
  };

  return (
    <ModuleSection
      testId="contas-detectadas"
      icon={CalendarDays}
      title="Contas que se repetem"
      description={onTrack
        ? 'Achadas nos seus extratos dos últimos 12 meses. Toque em Acompanhar nas que quer cadastrar: você confirma cada pagamento e recebe o lembrete.'
        : 'Achadas nos seus extratos dos últimos 12 meses. Servem para ver o mês: não lançam nada.'}
    >
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-2 text-center">
        <div className="rounded-lg border border-quantum-border bg-quantum-bg p-2">
          <dt className="text-xs text-quantum-fgMuted">Por mês</dt>
          <dd className="font-mono text-sm font-semibold text-quantum-fg">{brl(typical)}</dd>
        </div>
        <div className="rounded-lg border border-quantum-border bg-quantum-bg p-2">
          <dt className="text-xs text-quantum-fgMuted">Já saíram</dt>
          <dd className="font-mono text-sm font-semibold text-green-400">{paid.length} de {counted.length}</dd>
        </div>
        <div className="rounded-lg border border-quantum-border bg-quantum-bg p-2">
          <dt className="text-xs text-quantum-fgMuted">Faltam</dt>
          <dd className="font-mono text-sm font-semibold text-quantum-fg">{brl(pending)}</dd>
        </div>
      </dl>

      {result.coveredUntil && result.coveredUntil < today && (
        <p className="text-xs text-quantum-fgMuted">
          Os extratos vão até {br(result.coveredUntil)}. O que saiu depois só aparece quando você importar o próximo.
        </p>
      )}

      <div>
        <p className="mb-2 text-xs font-semibold text-quantum-fg">Calendário de {monthName}</p>
        <div aria-label={`Calendário de ${monthName}`} className="grid grid-cols-7 gap-1 text-center text-xs">
          {WEEKDAYS.map((w, i) => <div key={i} aria-hidden="true" className="py-1 text-quantum-fgMuted">{w}</div>)}
          {Array.from({ length: firstWeekday }, (_, i) => <div key={`v${i}`} aria-hidden="true" />)}
          {Array.from({ length: lastDay }, (_, i) => {
            const day = i + 1;
            const bills = byDay.get(day) ?? [];
            const selected = selectedDay === day;
            const label = bills.length
              ? `Dia ${day}: ${bills.map(b => b.label).join(', ')}`
              : `Dia ${day}`;
            return (
              <button
                key={day}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                disabled={bills.length === 0}
                onClick={() => setSelectedDay(selected ? null : day)}
                className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border text-quantum-fg transition-colors ${
                  selected ? 'border-blue-500 bg-blue-500/10'
                    : day === todayDay ? 'border-quantum-fgMuted' : 'border-transparent'
                } ${bills.length ? 'hover:bg-quantum-bg' : 'text-quantum-fgMuted'}`}
              >
                <span>{day}</span>
                {bills.length > 0 && (
                  <span className="flex gap-0.5" aria-hidden="true">
                    {bills.slice(0, 3).map(b => <span key={b.key} className={`h-1.5 w-1.5 rounded-full ${DOT[b.status]}`} />)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-2 flex flex-wrap gap-3 text-xs text-quantum-fgMuted">
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-green-400" />já saiu</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-blue-400" />prevista</span>
          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" />ainda não apareceu</span>
        </p>
      </div>

      {selectedDay !== null && (
        <button type="button" onClick={() => setSelectedDay(null)} className="text-xs text-blue-400 hover:underline">
          Mostrando o dia {selectedDay}. Ver o mês todo
        </button>
      )}

      {last && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2 text-sm">
          <p className="flex min-w-0 items-start gap-2 text-quantum-fg">
            <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />
            <span className="min-w-0 break-words">
              {last.undone
                ? `Desfeito: ${last.bill.label} saiu das contas cadastradas.`
                : `${last.bill.label} está cadastrada: todo mês no dia ${last.bill.typicalDay}, ${brl(last.bill.typicalCents)}. Não lança sozinha; você confirma cada pagamento.`}
            </span>
          </p>
          {!last.undone && last.id && onUntrack && (
            <button type="button" onClick={() => void untrack()} disabled={busyKey !== null} className={`${moduleSecondaryButton} min-h-11 px-3 text-sm`}>
              <Undo2 aria-hidden="true" className="h-4 w-4" />
              Desfazer
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      <ul className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg" data-testid="contas-detectadas-lista">
        {list.map(bill => {
          const isHidden = hidden.includes(bill.key);
          return (
            <li key={bill.key} className={`flex items-start gap-3 px-3 py-3 ${isHidden ? 'opacity-60' : ''}`}>
              <span className="mt-0.5 w-12 shrink-0 rounded-md border border-quantum-border bg-quantum-card py-1 text-center text-xs text-quantum-fgMuted">
                dia {dueDay(bill)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-quantum-fg" title={bill.name}>{bill.label}</p>
                <p className="text-xs">
                  <span className="text-quantum-fgMuted">{bill.category} · {bill.months} meses · </span>
                  <StatusText bill={bill} />
                </p>
                {bill.increasePct !== undefined && (
                  <p className="text-xs text-amber-400">Subiu {bill.increasePct}% em relação aos meses anteriores.</p>
                )}
                {onTrack && !isHidden && bill.cardInvoice && (
                  <p className="mt-1 text-xs text-quantum-fgMuted">Fatura do cartão: já aparece sozinha em Este mês.</p>
                )}
                {onTrack && !isHidden && !bill.cardInvoice && (isBillTracked(bill, existingTasks) ? (
                  <p className="mt-1 flex items-center gap-1 text-xs text-green-400">
                    <Check aria-hidden="true" className="h-3.5 w-3.5" /> Já cadastrada
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => void track(bill)}
                    disabled={busyKey !== null}
                    aria-label={`Acompanhar ${bill.label}`}
                    className={`${modulePrimaryButton} mt-2 min-h-11 px-3 text-sm`}
                  >
                    <BellRing aria-hidden="true" className="h-4 w-4" />
                    {busyKey === bill.key ? 'Cadastrando…' : 'Acompanhar'}
                  </button>
                ))}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="font-mono text-sm font-semibold text-quantum-fg">{brl(bill.typicalCents)}</span>
                <button
                  type="button"
                  onClick={() => toggleHidden(bill.key)}
                  className="flex min-h-8 items-center gap-1 text-xs text-quantum-fgMuted hover:text-quantum-fg"
                  aria-label={isHidden ? `Voltar a mostrar ${bill.label}` : `${bill.label} não é conta: ocultar`}
                >
                  <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
                  {isHidden ? 'Mostrar' : 'Não é conta'}
                </button>
              </div>
            </li>
          );
        })}
        {list.length === 0 && (
          <li className="px-3 py-4 text-center text-sm text-quantum-fgMuted">Nenhuma conta para mostrar.</li>
        )}
      </ul>

      {hiddenCount > 0 && (
        <button type="button" onClick={() => setShowHidden(v => !v)} className={`${moduleSecondaryButton} min-h-11 w-full text-sm`}>
          {showHidden ? 'Esconder as ocultas' : `Ver ${hiddenCount} ${hiddenCount === 1 ? 'oculta' : 'ocultas'}`}
        </button>
      )}
    </ModuleSection>
  );
}
