import { useState, useCallback, useMemo, useRef } from 'react';
import { ShoppingCart, Plus, Trash2, Calendar, CheckCircle2, Circle, Clock, ClipboardPaste } from 'lucide-react';
import toast from 'react-hot-toast';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { ShoppingList } from '../../shared/types/shopping';
import type { Transaction } from '../../shared/types/transaction';
import { currentMonthStr, useBudgets } from '../../hooks/useBudgets';
import { MARKET_BUDGET_CATEGORY, marketCashImpact, summarizeMarketMonth } from './lib/marketBudget';
import MarketBudgetCard from './components/MarketBudgetCard';
import CestaNoTempoCard from './components/CestaNoTempoCard';
import PackageCompareCard from './components/PackageCompareCard';
import { restockLineTotalCents, suggestRestock, type RestockSuggestion } from './lib/restock';
import { basketInflation } from './lib/basketInflation';
import { compareWithOfficial } from './lib/officialFoodInflation';
import { useOfficialFoodInflation } from './hooks/useOfficialFoodInflation';
import { comparePackages } from './lib/unitPrice';
import { resumirPrecos } from './lib/shoppingSummary';
import { useShoppingLists } from './hooks/useShoppingLists';
import { usePriceObservations } from './hooks/usePriceObservations';
import { observationsForProduct, paidObservations } from './hooks/priceObservationRules';
import { useNfceTributos, type ResumoMensalTributos } from './hooks/useNfceTributos';
import { useNfceNotas } from './hooks/useNfceNotas';
import NotasGuardadasCard from './components/NotasGuardadasCard';
import ShoppingListForm from './components/ShoppingListForm';
import ShoppingListView from './components/ShoppingListView';
import PriceHistoryPanel from './components/PriceHistoryPanel';
import NfceImportPanel from './components/NfceImportPanel';
import PriceIntelligencePanel from './components/PriceIntelligencePanel';
import ProductIdentityPanel from './components/ProductIdentityPanel';
import ProductAliasMemoryPanel from './components/ProductAliasMemoryPanel';
import { useProductAliasMemory } from './hooks/useProductAliasMemory';
import ShoppingRadarCard from './components/ShoppingRadarCard';
import type { AddItemPayload, NewListInput } from './hooks/useShoppingLists';
import { modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

interface Props {
  availableCents?: number | null;
  uid: string;
  /** Lançamentos para medir o gasto do mês com mercado (categoria Alimentação). */
  transactions?: Transaction[];
  /** Todos os lançamentos já carregaram (necessário para a sobra do mês passado). */
  historyComplete?: boolean;
}

const NO_TRANSACTIONS: Transaction[] = [];

function monthName(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' });
}

const STATUS_LABEL: Record<ShoppingList['status'], string> = {
  open: 'Aberta',
  in_progress: 'Em andamento',
  done: 'Concluída',
};

const STATUS_ICON: Record<ShoppingList['status'], React.ReactNode> = {
  open: <Circle size={14} className="text-blue-400" />,
  in_progress: <Clock size={14} className="text-yellow-400" />,
  done: <CheckCircle2 size={14} className="text-green-400" />,
};

export default function ShoppingPage({ availableCents = null, uid, transactions = NO_TRANSACTIONS, historyComplete = false }: Props) {
  const { lists, loading, createList, deleteList, checkItem, removeItem, finishList } = useShoppingLists(uid);
  const { observations: allObservations, recordObservations, referenceReady } = usePriceObservations(uid);
  const today = todayLocalISO();
  // Tudo nesta tela parte dos preços pagos; estimativa de lista não prova compra.
  const observations = useMemo(() => paidObservations(allObservations, today), [allObservations, today]);
  const aliasMemory = useProductAliasMemory(uid);
  const { resumoMensal, salvar: salvarTributos } = useNfceTributos(uid);
  const { notas, chaves: notasGuardadas, noLimite: notasNoLimite, guardar: guardarNota, excluir: excluirNota } = useNfceNotas(uid);
  const [showForm, setShowForm] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [showNfceImport, setShowNfceImport] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [priceHistoryProduct, setPriceHistoryProduct] = useState<string | null>(null);
  const { insights: budgetInsights, budgets, coverage, loading: budgetsLoading, addBudget, updateBudget } = useBudgets(uid, transactions, { historyComplete });

  const month = currentMonthStr();
  const marketInsight = budgetInsights.find(
    (b) => b.month === month && b.category.trim().toLowerCase() === MARKET_BUDGET_CATEGORY.toLowerCase(),
  ) ?? null;
  const marketBudget = useMemo(
    () => (marketInsight
      ? { targetCents: marketInsight.limitCents, spentCents: marketInsight.spentCents }
      : null),
    [marketInsight],
  );
  const marketSummary = useMemo(
    () => (marketBudget ? summarizeMarketMonth(marketBudget, lists, month) : null),
    [marketBudget, lists, month],
  );

  const cashImpact = !loading && !budgetsLoading && coverage === 'ready' && historyComplete && marketSummary
    ? marketCashImpact(availableCents, marketSummary.remainingCents, marketSummary.openListsCents)
    : undefined;

  const handleSaveMarketBudget = useCallback(async (targetReais: number) => {
    const existing = budgets.find(
      (b) => b.month === month && b.category.trim().toLowerCase() === MARKET_BUDGET_CATEGORY.toLowerCase(),
    );
    if (existing) await updateBudget(existing.id, { targetAmount: targetReais });
    else await addBudget({ category: MARKET_BUDGET_CATEGORY, targetAmount: targetReais, period: 'monthly', month });
  }, [budgets, month, addBudget, updateBudget]);

  const selectedList = lists.find((l) => l.id === selectedListId) ?? null;

  const handleCreateList = useCallback(async (list: NewListInput) => {
    const { name, items } = list;
    // O preço estimado fica só na lista: não entra no histórico de preços pagos.
    await createList(list);
    toast.success(`Lista "${name}" criada com ${items.length} item${items.length !== 1 ? 's' : ''}`);
  }, [createList]);

  const handleDeleteList = useCallback(async (listId: string, listName: string) => {
    if (!confirm(`Excluir lista "${listName}"?`)) return;
    try {
      await deleteList(listId);
      if (selectedListId === listId) setSelectedListId(null);
      toast.success('Lista excluída.');
    } catch {
      toast.error('Erro ao excluir lista.');
    }
  }, [deleteList, selectedListId]);

  const handleShowPriceHistory = useCallback((productName: string) => {
    setPriceHistoryProduct(productName);
  }, []);

  const restock = useMemo(() => suggestRestock(observations, today), [observations, today]);
  const inflation = useMemo(() => basketInflation(observations, today), [observations, today]);
  const officialMonths = useOfficialFoodInflation(inflation !== null);
  const officialComparison = useMemo(() => compareWithOfficial(inflation, officialMonths), [inflation, officialMonths]);
  const packageComparisons = useMemo(() => comparePackages(observations, today), [observations, today]);

  /** O mesmo até a lista entrar: tocar de novo depois de uma falha não cria duas. */
  const restockListId = useRef<string>(crypto.randomUUID());
  const handleCreateRestockList = useCallback(async (items: RestockSuggestion[]) => {
    const [, m, d] = today.split('-');
    const payload: AddItemPayload[] = items.map((s) => {
      return {
        productName: s.displayName,
        quantity: s.quantity,
        unit: s.unit,
        estimatedUnitPriceCents: s.lastUnitPriceCents,
        estimatedTotalCents: restockLineTotalCents(s.quantity, s.lastUnitPriceCents) as Centavos,
        notes: `Último preço em ${s.lastStore}`,
      };
    });
    await handleCreateList({ id: restockListId.current, name: `Reposição ${d}/${m}`, items: payload });
    restockListId.current = crypto.randomUUID();
  }, [today, handleCreateList]);

  // Stats
  const resumoPrecos = useMemo(() => resumirPrecos(observations), [observations]);
  const openCount = lists.filter((l) => l.status !== 'done').length;
  const doneLists = lists.filter((l) => l.status === 'done');
  // Em andamento primeiro; as concluídas só ocupam a tela quando não há lista aberta.
  const visibleLists = [
    ...lists.filter((l) => l.status === 'in_progress'), ...lists.filter((l) => l.status === 'open'),
    ...(showDone || openCount === 0 ? doneLists : []),
  ];
  const totalEstimated = lists
    .filter((l) => l.status !== 'done')
    .reduce((acc, l) => acc + l.estimatedTotalCents, 0) as Centavos;

  if (selectedList) {
    return (
      <div className="space-y-4">
        <ShoppingListView
          list={selectedList}
          onBack={() => setSelectedListId(null)}
          onCheckItem={(itemId, payload) => checkItem(selectedList.id, itemId, payload)}
          onRemoveItem={(itemId) => removeItem(selectedList.id, itemId)}
          onFinish={() => finishList(selectedList.id)}
          onShowPriceHistory={handleShowPriceHistory}
          marketBudget={historyComplete ? marketBudget : null}
          month={month}
          observations={observations}
        />
        {priceHistoryProduct && (
          <PriceHistoryPanel
            productName={priceHistoryProduct}
            observations={observationsForProduct(observations, priceHistoryProduct)}
            onClose={() => setPriceHistoryProduct(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="max-sm:sr-only text-2xl font-semibold text-quantum-fg flex items-center gap-2">
            <ShoppingCart className="text-blue-400" size={26} />
            Compras
          </h1>
          <p className="text-quantum-muted text-sm mt-1">
            Planeje suas compras e acompanhe os gastos reais e estimados
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            onClick={() => setShowNfceImport(true)}
            className={moduleSecondaryButton}
          >
            <ClipboardPaste size={16} /> Importar NFC-e
          </button>
          <button
            onClick={() => setShowForm(true)}
            className={modulePrimaryButton}
          >
            <Plus size={16} /> Nova lista
          </button>
        </div>
      </div>

      {/* Stats — também aparecem só com notas importadas, sem listas */}
      {(lists.length > 0 || observations.length > 0) && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4" data-testid="compras-resumo">
          <div className="bg-quantum-card border border-quantum-border rounded-xl p-4">
            <p className="text-xs text-quantum-muted">Listas ativas</p>
            <p className="text-2xl font-semibold text-blue-400 mt-1">{openCount}</p>
          </div>
          <div className="bg-quantum-card border border-quantum-border rounded-xl p-4">
            <p className="text-xs text-quantum-muted">Estimado (ativas)</p>
            <p className="text-2xl font-semibold text-quantum-fg mt-1 font-mono">{formatBRL(totalEstimated)}</p>
          </div>
          <div className="bg-quantum-card border border-quantum-border rounded-xl p-4 col-span-2 sm:col-span-1">
            <p className="text-xs text-quantum-muted">Preços registrados</p>
            <p className="text-2xl font-semibold text-quantum-fg mt-1">{observations.length}</p>
            {resumoPrecos && (
              <p className="text-xs text-quantum-muted mt-1">
                {resumoPrecos.lojas} {resumoPrecos.lojas === 1 ? 'loja' : 'lojas'} · último em {resumoPrecos.ultimo}
              </p>
            )}
          </div>
        </div>
      )}

      {/* A lista em aberto vem antes das análises: é o que se usa no mercado. */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 rounded-full border-2 border-blue-500/30 border-t-blue-500 animate-spin" />
        </div>
      ) : lists.length === 0 ? (
        <div className="text-center py-8 space-y-3">
          <ShoppingCart size={40} className="text-quantum-border mx-auto" />
          <p className="text-quantum-muted">Nenhuma lista criada ainda.</p>
          <button
            onClick={() => setShowForm(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm text-blue-400 border border-blue-400/30 rounded-lg hover:bg-blue-500/10 transition-colors"
          >
            <Plus size={14} /> Criar primeira lista
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Active lists first, done at bottom */}
          {visibleLists.map((list) => {
            const checkedCount = list.items.filter((it) => it.checked).length;
            const totalItems = list.items.length;
            return (
              <div
                key={list.id}
                className={`relative bg-quantum-card border rounded-xl p-4 hover:border-quantum-accent/40 transition-colors ${
                  list.status === 'done' ? 'border-quantum-border/50 opacity-70' : 'border-quantum-border'
                }`}
              >
                {/* Cobre o cartão; excluir fica ao lado, e não dentro, deste botão. */}
                <button
                  type="button"
                  aria-label={`Abrir lista ${list.name}`}
                  onClick={() => setSelectedListId(list.id)}
                  className="absolute inset-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent"
                />
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      {STATUS_ICON[list.status]}
                      <span className="font-medium text-quantum-fg truncate">{list.name}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1 text-xs text-quantum-muted">
                      <span>{STATUS_LABEL[list.status]}</span>
                      {list.scheduledDate && (
                        <span className="flex items-center gap-1">
                          <Calendar size={10} />
                          {new Date(list.scheduledDate + 'T12:00:00').toLocaleDateString('pt-BR')}
                        </span>
                      )}
                      <span>{totalItems} {totalItems === 1 ? 'item' : 'itens'}</span>
                    </div>
                    {totalItems > 0 && (
                      <div className="mt-2">
                        <div className="w-full bg-quantum-bg rounded-full h-1.5">
                          <div
                            className="bg-blue-500 h-1.5 rounded-full transition-colors"
                            style={{ width: `${totalItems > 0 ? (checkedCount / totalItems) * 100 : 0}%` }}
                          />
                        </div>
                        <p className="text-xs text-quantum-muted mt-1">{checkedCount}/{totalItems} comprados</p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span className="text-quantum-fg font-mono font-medium text-sm">
                      {formatBRL(list.estimatedTotalCents)}
                    </span>
                    {list.actualTotalCents !== undefined && list.actualTotalCents > 0 && (
                      <span className="text-xs text-green-400 font-mono">
                        real: {formatBRL(list.actualTotalCents)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteList(list.id, list.name)}
                      aria-label={`Excluir lista ${list.name}`}
                      className="relative -mb-3 -mr-3 grid h-11 w-11 place-items-center rounded-lg text-quantum-fgMuted hover:text-quantum-red transition-colors"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {doneLists.length > 0 && openCount > 0 && (
            <button type="button" aria-expanded={showDone} onClick={() => setShowDone(v => !v)}
              className="min-h-11 text-sm font-semibold text-quantum-accent">
              {showDone ? 'Ocultar' : 'Ver'} {doneLists.length === 1 ? '1 lista concluída' : `${doneLists.length} listas concluídas`}
            </button>
          )}
        </div>
      )}

      {!budgetsLoading && (
        <MarketBudgetCard summary={marketSummary} carriedCents={marketInsight?.carriedCents ?? 0} monthLabel={monthName(month)} historyComplete={historyComplete} onSave={handleSaveMarketBudget} />
      )}

      {cashImpact && (
        <p className="break-words text-sm leading-relaxed text-quantum-fg">
          Listas abertas deste mês · {cashImpact} Confira se todos os itens têm preço.
        </p>
      )}

      {observations.length > 0 && (
        <CestaNoTempoCard
          restock={restock}
          inflation={inflation}
          official={officialComparison}
          onCreateRestockList={handleCreateRestockList}
        />
      )}

      <PackageCompareCard comparisons={packageComparisons} />

      <ImpostosDasComprasCard resumo={resumoMensal} />

      <NotasGuardadasCard notas={notas} noLimite={notasNoLimite} onExcluir={excluirNota} />

      {/* Radar de Compras — sinal acionável (economia + altas) sobre notas reais */}
      <ShoppingRadarCard
        observations={observations}
        onShowPriceHistory={handleShowPriceHistory}
      />

      {/* Inteligência de preços (aparece quando há observações registradas) */}
      <PriceIntelligencePanel
        observations={observations}
        activeList={lists.find((l) => l.status !== 'done' && l.items.length > 0) ?? null}
        onShowPriceHistory={handleShowPriceHistory}
      />

      {referenceReady && <ProductIdentityPanel observations={observations} aliases={aliasMemory.ready ? aliasMemory.aliases : undefined} />}
      <ProductAliasMemoryPanel memory={aliasMemory} />

      {/* Modals */}
      {showForm && (
        <ShoppingListForm
          onSave={handleCreateList}
          onClose={() => setShowForm(false)}
        />
      )}
      {showNfceImport && (
        <NfceImportPanel
          aliasMemory={aliasMemory}
          referenceHistory={referenceReady ? observations : undefined}
          onClose={() => setShowNfceImport(false)}
          onRecordObservations={recordObservations}
          onRecordTributos={salvarTributos}
          onRecordNota={guardarNota}
          notasGuardadas={notasGuardadas}
        />
      )}
      {priceHistoryProduct && (
        <PriceHistoryPanel
          productName={priceHistoryProduct}
          observations={observationsForProduct(observations, priceHistoryProduct)}
          onClose={() => setPriceHistoryProduct(null)}
        />
      )}
    </div>
  );
}

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function rotuloMes(mes: string): string {
  const [ano, m] = mes.split('-');
  return `${NOMES_MES[Number(m) - 1] ?? m}/${ano}`;
}

/** Impostos pagos nas compras, por mês, somando o que as NFC-e informam. */
function ImpostosDasComprasCard({ resumo }: { resumo: ResumoMensalTributos[] }) {
  if (resumo.length === 0) return null;
  return (
    <section className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3" data-testid="impostos-das-compras">
      <div>
        <h2 className="text-sm font-semibold text-quantum-fg">Impostos nas suas compras</h2>
        <p className="text-xs text-quantum-muted">Soma dos valores informados nas notas fiscais importadas.</p>
      </div>
      <ul className="divide-y divide-quantum-border">
        {resumo.slice(0, 6).map((r) => (
          <li key={r.mes} className="py-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
            <span className="text-quantum-fg font-medium w-20">{rotuloMes(r.mes)}</span>
            <span className="text-xs text-quantum-muted">
              {r.notas} {r.notas === 1 ? 'nota' : 'notas'} · {formatBRL(r.comprasCents)} em compras
            </span>
            <span className="text-xs text-quantum-muted ml-auto">
              Tributos <span className="font-mono text-quantum-fg">{formatBRL(r.aproximadoCents)}</span>
              {r.percentualAproximado !== null && <> ({r.percentualAproximado}%)</>}
              {(r.cbsCents > 0 || r.ibsCents > 0) && (
                <> · CBS <span className="font-mono text-quantum-fg">{formatBRL(r.cbsCents)}</span>
                {' '}· IBS <span className="font-mono text-quantum-fg">{formatBRL(r.ibsCents)}</span></>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
