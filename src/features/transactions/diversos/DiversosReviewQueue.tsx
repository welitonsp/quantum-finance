// Fila "Revisar Diversos" em Movimentações: um pagador por linha, do maior valor
// para o menor. Escolher a categoria muda todos os lançamentos daquele pagador
// que estão em Diversos e cria a regra para os próximos (Monarch e Copilot
// fazem a revisão assim). Desfazer volta as categorias e tira a regra criada.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Tags, Undo2 } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import type { UserCategoryRule } from '../../../hooks/useCategoryRules';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { fitsType } from '../../../utils/userCategoryRules';
import { categoryTypeLookup } from '../../../utils/categoryDirection';
import type { CategoryType } from '../../../shared/schemas/categorySchemas';
import { FALLBACK_CATEGORY } from '../../../utils/aiCategorize';
import { ModuleSection, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../../shared/components/ui/ModuleLayout';
import { diversosQueue, type DiversosGroup } from './diversosQueue';

const FIRST_ROWS = 3;
const MORE_ROWS = 10;

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

function shortDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export interface DiversosApplyResult {
  /** A regra para os próximos foi gravada (descrição genérica não grava). */
  ruleCreated: boolean;
}

interface Props {
  transactions: readonly Transaction[];
  categories: ReadonlyArray<{ name: string; type?: CategoryType }>;
  userRules?: UserCategoryRule[];
  /** Muda os lançamentos do grupo e, quando dá, grava a regra. */
  onApply: (group: DiversosGroup, category: string) => Promise<DiversosApplyResult>;
  /** Volta a última mudança feita pela fila. */
  onUndo?: (group: DiversosGroup, category: string, ruleCreated: boolean) => Promise<void>;
}

interface LastChange {
  group: DiversosGroup;
  category: string;
  ruleCreated: boolean;
  undone: boolean;
}

export default function DiversosReviewQueue({ transactions, categories, userRules, onApply, onUndo }: Props) {
  const titleId = useId();
  const categoryNames = useMemo(
    () => categories.map(c => c.name).filter(name => name && name !== FALLBACK_CATEGORY),
    [categories],
  );
  const categoryTypes = useMemo(
    () => categoryTypeLookup(categories.flatMap(c => (c.type ? [{ name: c.name, type: c.type }] : []))),
    [categories],
  );
  const queue = useMemo(
    () => diversosQueue(transactions, { ...(userRules ? { userRules } : {}), categoryNames, categoryTypes }),
    [transactions, userRules, categoryNames, categoryTypes],
  );

  const [choices, setChoices] = useState<Record<string, string>>({});
  // Recolhida ao entrar: a lista de lançamentos fica à vista e a fila abre com um toque.
  const [open, setOpen] = useState(false);
  // O botão troca de lugar: o foco do teclado vai junto.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  const toggle = (next: boolean) => { toggled.current = true; setOpen(next); };
  useEffect(() => { if (toggled.current) toggleRef.current?.focus(); }, [open]);
  const [visible, setVisible] = useState(FIRST_ROWS);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [last, setLast] = useState<LastChange | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (queue.groups.length === 0 && !(open && last)) return null;

  const rows = queue.groups.slice(0, visible);
  const hidden = queue.groups.length - rows.length;

  const apply = async (group: DiversosGroup) => {
    const category = choices[group.key] ?? group.suggestedCategory ?? '';
    if (!category || busyKey) return;
    setBusyKey(group.key);
    setError(null);
    try {
      const { ruleCreated } = await onApply(group, category);
      setLast({ group, category, ruleCreated, undone: false });
    } catch {
      setError('Não deu para mudar a categoria agora. Nada foi alterado; tente de novo.');
    } finally {
      setBusyKey(null);
    }
  };

  const undo = async () => {
    if (!last || !onUndo || undoing) return;
    setUndoing(true);
    setError(null);
    try {
      await onUndo(last.group, last.category, last.ruleCreated);
      setLast({ ...last, undone: true });
    } catch {
      setError('Não deu para desfazer agora. Tente de novo pela seleção em lote da lista.');
    } finally {
      setUndoing(false);
    }
  };

  const count = last?.group.ids.length ?? 0;

  if (!open) {
    return (
      <section
        data-testid="diversos-review-queue"
        aria-label="Revisar Diversos"
        className={`${moduleCard} flex min-w-0 flex-1 basis-0 items-center gap-2 py-1.5 pl-3 pr-1.5 sm:basis-80 sm:gap-3 sm:pl-4`}
      >
        <Tags aria-hidden="true" className="h-4 w-4 shrink-0 text-blue-400 max-sm:hidden" />
        <p className="min-w-0 flex-1 text-xs text-quantum-fgMuted sm:text-sm">
          <span className="font-semibold text-quantum-fg"><span className="max-sm:sr-only">Revisar </span>Diversos</span>
          {' · '}{queue.count}<span className="max-sm:sr-only"> {queue.count === 1 ? 'lançamento' : 'lançamentos'}</span>
          <span className="hidden xl:inline"> de {plural(queue.groups.length, 'pagador', 'pagadores')}, {brl(queue.outCents)} em saídas</span>
        </p>
        <button type="button" aria-expanded={false} aria-label="Abrir Revisar Diversos" ref={toggleRef} onClick={() => toggle(true)} className={`${moduleSecondaryButton} min-h-11 shrink-0 px-3 text-sm`}>
          Revisar
        </button>
      </section>
    );
  }

  return (
    <ModuleSection
      testId="diversos-review-queue"
      className="order-last min-w-0 basis-full"
      icon={Tags}
      title={<span id={titleId}>Revisar Diversos</span>}
      description={queue.groups.length > 0
        ? `${plural(queue.groups.length, 'pagador', 'pagadores')} com ${plural(queue.count, 'lançamento', 'lançamentos')} em Diversos, ${brl(queue.outCents)} em saídas. A categoria vale para todos do pagador e para os próximos.`
        : 'Nada mais em Diversos.'}
      actions={(
        <button type="button" aria-expanded aria-label="Recolher Revisar Diversos" ref={toggleRef} onClick={() => toggle(false)} className={`${moduleSecondaryButton} min-h-11 px-3 text-sm`}>
          Recolher
        </button>
      )}
    >
      {last && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2 text-sm">
          <p className="flex min-w-0 items-start gap-2 text-quantum-fg">
            <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />
            <span className="min-w-0 break-words">
              {last.undone
                ? `Desfeito: ${last.group.example} voltou para Diversos.`
                : `${last.group.example}: ${plural(count, 'lançamento foi', 'lançamentos foram')} para ${last.category}${last.ruleCreated ? ', e os próximos também vão.' : '.'}`}
            </span>
          </p>
          {!last.undone && onUndo && (
            <button type="button" onClick={() => void undo()} disabled={undoing} className={`${moduleSecondaryButton} min-h-11 px-3 text-sm`}>
              <Undo2 aria-hidden="true" className="h-4 w-4" />
              {undoing ? 'Desfazendo…' : 'Desfazer'}
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      {rows.length > 0 && (
        <ul aria-labelledby={titleId} className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg">
          {rows.map((group, index) => {
            const chosen = choices[group.key] ?? group.suggestedCategory ?? '';
            const options = categoryNames.filter(name => fitsType(name, group.type, categoryTypes));
            const busy = busyKey === group.key;
            const selectId = `${titleId}-categoria-${index}`;
            return (
              <li key={group.key} className="space-y-2 px-3 py-3" data-testid="diversos-group">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-quantum-fg" title={group.example}>{group.example}</p>
                    <p className="text-xs text-quantum-fgMuted">
                      {plural(group.ids.length, 'lançamento', 'lançamentos')} · último em {shortDate(group.lastDate)}
                      {group.direction === 'in' ? ' · entrada' : ''}
                    </p>
                  </div>
                  <p className={`shrink-0 font-mono text-sm font-semibold ${group.direction === 'in' ? 'text-green-400' : 'text-quantum-fg'}`}>
                    {brl(group.totalCents)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <label htmlFor={selectId} className="sr-only">Categoria para {group.example}</label>
                  <select
                    id={selectId}
                    value={chosen}
                    onChange={e => setChoices(prev => ({ ...prev, [group.key]: e.target.value }))}
                    disabled={busy}
                    className="min-h-11 min-w-0 flex-1 rounded-lg border border-quantum-border bg-quantum-card px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  >
                    <option value="">Escolha a categoria</option>
                    {options.map(name => <option key={name} value={name}>{name}</option>)}
                  </select>
                  <button
                    type="button"
                    onClick={() => void apply(group)}
                    disabled={!chosen || busyKey !== null}
                    aria-label={`Aplicar ${chosen || 'categoria'} a ${group.example}`}
                    className={`${modulePrimaryButton} min-h-11 shrink-0 px-4 text-sm`}
                  >
                    {busy ? 'Aplicando…' : 'Aplicar'}
                  </button>
                </div>
                {group.suggestedCategory && !choices[group.key] && (
                  <p className="text-xs text-quantum-fgMuted">Sugestão pelo seu histórico e pelas suas regras.</p>
                )}
                {!group.canCreateRule && (
                  <p className="text-xs text-quantum-fgMuted">Descrição genérica: muda só estes, sem criar regra.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {hidden > 0 && (
        <button type="button" onClick={() => setVisible(v => v + MORE_ROWS)} className={`${moduleSecondaryButton} min-h-11 w-full text-sm`}>
          Mostrar mais {Math.min(MORE_ROWS, hidden)} de {plural(hidden, 'pagador', 'pagadores')}
        </button>
      )}
    </ModuleSection>
  );
}
