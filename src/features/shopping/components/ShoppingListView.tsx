import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Trash2, ChevronLeft, Link, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL, toCentavos } from '../../../shared/types/money';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation, ShoppingList, ShoppingListItem } from '../../../shared/types/shopping';
import { checkListAgainstBudget, type MarketBudgetInput } from '../lib/marketBudget';
import {
  cheapestSplitBasket, compareBasketAcrossStores, productUnitKey,
} from '../lib/priceIntelligence';
import ListStoreAdvice from './ListStoreAdvice';
import { lineTotalCents } from '../lib/lineTotal';
import { pricePerBaseUnit } from '../lib/unitPrice';
import { compareKnownPrices, ListConflictError } from '../hooks/shoppingListItems';
import type { CheckItemPayload } from '../hooks/useShoppingLists';

interface Props {
  list: ShoppingList;
  onBack: () => void;
  onCheckItem: (itemId: string, payload: CheckItemPayload) => Promise<void>;
  onRemoveItem: (itemId: string) => Promise<void>;
  onFinish: () => Promise<void>;
  onShowPriceHistory: (productName: string) => void;
  /** Teto e gasto do mercado no mês; null quando não há orçamento definido. */
  marketBudget?: MarketBudgetInput | null;
  /** Mês do teto e do gasto, em aaaa-mm. */
  month: string;
  /** Preços já registrados, para sugerir onde comprar. */
  observations?: PriceObservation[];
}

const STATUS_LABEL: Record<ShoppingList['status'], string> = {
  open: 'Aberta',
  in_progress: 'Em andamento',
  done: 'Concluída',
};

const STATUS_COLOR: Record<ShoppingList['status'], string> = {
  open: 'text-blue-400',
  in_progress: 'text-yellow-400',
  done: 'text-green-400',
};

function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return d && m ? `${d}/${m}` : iso;
}

/** Em g e mL ninguém sabe o preço de um grama: ali a pessoa informa o total da linha. */
function asksLineTotal(unit: string): boolean {
  return unit === 'g' || unit === 'mL';
}

type RealPrice =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'ok'; totalCents: Centavos; unitCents?: Centavos };

/** Campo vazio é "sem preço"; texto que não vira valor é erro, nunca silêncio. */
function readRealPrice(item: ShoppingListItem, raw: string): RealPrice {
  const text = raw.trim();
  if (text === '') return { kind: 'empty' };
  try {
    const cents = toCentavos(text);
    if (cents <= 0) return { kind: 'invalid' };
    if (asksLineTotal(item.unit)) return { kind: 'ok', totalCents: cents };
    const totalCents = lineTotalCents(item.quantity, cents);
    return totalCents === null ? { kind: 'invalid' } : { kind: 'ok', totalCents, unitCents: cents };
  } catch {
    return { kind: 'invalid' };
  }
}

export default function ShoppingListView({
  list, onBack, onCheckItem, onRemoveItem, onFinish, onShowPriceHistory, marketBudget = null, month, observations = [],
}: Props) {
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [actualPrices, setActualPrices] = useState<Record<string, string>>({});

  const checkedCount = list.items.filter((it) => it.checked).length;
  const budgetCheck = marketBudget ? checkListAgainstBudget(list, marketBudget, month) : null;

  const storeAdvice = useMemo(() => {
    if (list.status === 'done' || list.items.length === 0 || observations.length === 0) return null;
    const pending = list.items.filter((it) => !it.checked);
    if (pending.length === 0) return null;
    const split = cheapestSplitBasket(pending, observations);
    return { comparison: compareBasketAcrossStores(pending, observations), split };
  }, [list, observations]);

  const cheapestByKey = useMemo(
    () => new Map((storeAdvice?.split.items ?? []).map((it) => [productUnitKey(it.productKey, it.unit), it])),
    [storeAdvice],
  );
  const totalItems = list.items.length;

  async function handleToggleItem(item: ShoppingListItem) {
    const price: RealPrice = item.checked ? { kind: 'empty' } : readRealPrice(item, actualPrices[item.id] ?? '');
    if (price.kind === 'invalid') {
      toast.error('Preço inválido. Use um valor como 12,50 ou deixe o campo vazio.');
      return;
    }
    setCheckingId(item.id);
    try {
      if (!item.checked) {
        const checkPayload: CheckItemPayload = { checked: true };
        if (price.kind === 'ok') {
          checkPayload.actualTotalCents = price.totalCents;
          if (price.unitCents !== undefined) checkPayload.actualUnitPriceCents = price.unitCents;
        }
        await onCheckItem(item.id, checkPayload);
        toast.success(`"${item.productName}" marcado como comprado`);
      } else {
        await onCheckItem(item.id, { checked: false });
      }
    } catch (error) {
      toast.error(error instanceof ListConflictError ? error.message : 'Erro ao atualizar item.');
    } finally {
      setCheckingId(null);
    }
  }

  async function handleRemove(itemId: string, productName: string) {
    try {
      await onRemoveItem(itemId);
      toast.success(`"${productName}" removido da lista`);
    } catch (error) {
      toast.error(error instanceof ListConflictError ? error.message : 'Erro ao remover item.');
    }
  }

  async function handleFinish() {
    try {
      await onFinish();
      toast.success('Lista marcada como concluída!');
    } catch (error) {
      toast.error(error instanceof ListConflictError ? error.message : 'Erro ao concluir lista.');
    }
  }

  const known = compareKnownPrices(list.items);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="text-quantum-muted hover:text-quantum-fg transition-colors">
            <ChevronLeft size={20} />
          </button>
          <div>
            <h2 className="text-xl font-semibold text-quantum-fg">{list.name}</h2>
            <div className="flex items-center gap-3 mt-0.5">
              <span className={`text-xs font-medium ${STATUS_COLOR[list.status]}`}>{STATUS_LABEL[list.status]}</span>
              {list.scheduledDate && (
                <span className="text-xs text-quantum-muted">
                  {new Date(list.scheduledDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                </span>
              )}
              {list.linkedTransactionId && (
                <span className="flex items-center gap-1 text-xs text-green-400">
                  <Link size={10} /> Vinculado
                </span>
              )}
            </div>
          </div>
        </div>
        {list.status !== 'done' && checkedCount === totalItems && totalItems > 0 && (
          <button
            onClick={handleFinish}
            className="px-3 py-1.5 text-xs bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors font-medium"
          >
            Concluir lista
          </button>
        )}
      </div>

      {/* Progresso */}
      {totalItems > 0 && (
        <div className="bg-quantum-card border border-quantum-border rounded-xl p-4">
          <div className="flex justify-between text-sm mb-2">
            <span className="text-quantum-muted">{checkedCount}/{totalItems} itens comprados</span>
            <span className="text-quantum-fg font-mono font-medium">{formatBRL(list.estimatedTotalCents)} estimado</span>
          </div>
          <div className="w-full bg-quantum-bg rounded-full h-2">
            <div
              className="bg-blue-500 h-2 rounded-full transition-colors"
              style={{ width: totalItems > 0 ? `${(checkedCount / totalItems) * 100}%` : '0%' }}
            />
          </div>
          {list.actualTotalCents !== undefined && list.actualTotalCents > 0 && (
            <div className="flex justify-between mt-2 text-sm">
              <span className="text-quantum-muted">Real até agora</span>
              <span className="text-quantum-fg font-mono font-medium">{formatBRL(list.actualTotalCents)}</span>
            </div>
          )}
          {known && (
            <div className="flex justify-between mt-1 text-xs">
              <span className="text-quantum-muted">vs estimado ({known.priced} de {known.marked} {known.marked === 1 ? 'comprado' : 'comprados'} com preço)</span>
              <span className={known.differenceCents > 0 ? 'text-green-400' : known.differenceCents < 0 ? 'text-red-400' : 'text-quantum-muted'}>
                {known.differenceCents > 0 ? '−' : known.differenceCents < 0 ? '+' : ''}{formatBRL(Math.abs(known.differenceCents) as Centavos)}
              </span>
            </div>
          )}
        </div>
      )}

      {budgetCheck && (
        <div
          data-testid="lista-orcamento"
          role={budgetCheck.level === 'estourado' ? 'alert' : undefined}
          className={`rounded-xl px-4 py-3 text-sm border ${
            budgetCheck.level === 'estourado'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
              : budgetCheck.level === 'perto'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
                : 'border-quantum-border text-quantum-muted'
          }`}
        >
          {budgetCheck.leftAfterCents < 0
            ? `Com esta lista (${formatBRL(budgetCheck.projectedCents)}), o mercado do mês passa ${formatBRL(-budgetCheck.leftAfterCents)} do teto.`
            : budgetCheck.level === 'perto'
              ? `Com esta lista (${formatBRL(budgetCheck.projectedCents)}), sobram só ${formatBRL(budgetCheck.leftAfterCents)} do teto do mercado.`
              : `Com esta lista (${formatBRL(budgetCheck.projectedCents)}), sobram ${formatBRL(budgetCheck.leftAfterCents)} do teto do mercado.`}
        </div>
      )}

      {storeAdvice && <ListStoreAdvice comparison={storeAdvice.comparison} split={storeAdvice.split} />}

      {/* Itens */}
      <div className="space-y-2">
        {list.items.length === 0 && (
          <p className="text-center text-quantum-muted text-sm py-8">Lista vazia. Adicione itens ao criar a lista.</p>
        )}
        {list.items.map((item) => (
          <div
            key={item.id}
            className={`border rounded-xl p-3 transition-colors ${
              item.checked ? 'bg-green-500/5 border-green-500/20' : 'bg-quantum-card border-quantum-border'
            }`}
          >
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => handleToggleItem(item)}
                aria-label={`Comprado: ${item.productName}`}
                aria-pressed={item.checked}
                disabled={checkingId === item.id}
                className="mt-0.5 text-quantum-muted hover:text-green-400 transition-colors shrink-0"
              >
                {item.checked
                  ? <CheckCircle2 size={18} className="text-green-400" />
                  : <Circle size={18} />
                }
              </button>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-sm font-medium ${item.checked ? 'line-through text-quantum-muted' : 'text-quantum-fg'}`}>
                    {item.productName}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-mono text-quantum-fg">
                      {item.checked && item.actualTotalCents !== undefined
                        ? <span className="text-green-400">{formatBRL(item.actualTotalCents)}</span>
                        : formatBRL(item.estimatedTotalCents)
                      }
                    </span>
                    <button
                      onClick={() => onShowPriceHistory(item.productName)}
                      className="text-quantum-muted hover:text-blue-400 transition-colors"
                      title="Ver histórico de preços"
                      aria-label={`Ver histórico de preços de ${item.productName}`}
                    >
                      <TrendingUp size={13} />
                    </button>
                    <button
                      onClick={() => handleRemove(item.id, item.productName)}
                      aria-label={`Remover ${item.productName}`}
                      className="text-quantum-muted hover:text-red-400 transition-colors"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-quantum-muted mt-0.5">
                  {item.quantity} {item.unit}
                  {item.store ? ` · ${item.store}` : ''}
                  {' · '}estimado: {formatBRL(item.estimatedUnitPriceCents)}/{item.unit}
                </p>
                {!item.checked && (() => {
                  const cheapest = cheapestByKey.get(productUnitKey(item.productName, item.unit));
                  if (!cheapest) return null;
                  const perBase = pricePerBaseUnit(item.productName, cheapest.unitPriceCents, cheapest.unit);
                  return (
                    <p className="text-xs text-emerald-400 mt-0.5">
                      Mais barato que você pagou: {formatBRL(cheapest.unitPriceCents)}/{cheapest.unit} em {cheapest.store} ({shortDate(cheapest.lastObservedAt)})
                      {perBase && perBase.per !== cheapest.unit && <span className="text-quantum-muted"> · {formatBRL(perBase.cents)}/{perBase.per}</span>}
                    </p>
                  );
                })()}
                {/* Campo para digitar preço real antes de marcar */}
                {!item.checked && (() => {
                  const label = asksLineTotal(item.unit) ? 'Total pago' : `Preço por ${item.unit}`;
                  const price = readRealPrice(item, actualPrices[item.id] ?? '');
                  return (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-2 text-xs text-quantum-muted">
                        {label}
                        <input
                          className="bg-quantum-bg border border-quantum-border rounded px-2 py-1 text-xs text-quantum-fg w-24 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                          inputMode="decimal"
                          placeholder="0,00"
                          aria-invalid={price.kind === 'invalid'}
                          value={actualPrices[item.id] ?? ''}
                          onChange={(e) => setActualPrices((p) => ({ ...p, [item.id]: e.target.value }))}
                        />
                      </label>
                      <span className={`text-xs ${price.kind === 'invalid' ? 'text-rose-400' : 'text-quantum-muted'}`}>
                        {price.kind === 'ok' ? `total ${formatBRL(price.totalCents)}`
                          : price.kind === 'invalid' ? 'valor inválido' : '(opcional)'}
                      </span>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
