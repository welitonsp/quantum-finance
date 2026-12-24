import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { X, Plus, Trash2, Settings, Tag, Search, Loader2, ArrowRight, Lightbulb } from 'lucide-react';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import toast from 'react-hot-toast';
import DataPrivacyPanel from '../features/settings/DataPrivacyPanel';
import MfaPanelFirebase from '../features/settings/MfaPanel';
import MfaPanelSupabase from '../features/settings/MfaPanelSupabase';
import { CardSmsPanel } from '../features/cardSms/CardSmsPanel';
import { DATA_BACKEND } from '../shared/config/backend';
import { useCategoryRules } from '../hooks/useCategoryRules';
import { useCategories } from '../hooks/useCategories';
import CategoryManager from './CategoryManager';
import { FALLBACK_CATEGORY, suggestCategoryRules } from '../utils/aiCategorize';
import type { Transaction } from '../shared/types/transaction';
import { isIncome } from '../utils/transactionUtils';
import { similarTransactions } from '../features/transactions/ruleFromEdit';

const MfaPanel = DATA_BACKEND === 'supabase' ? MfaPanelSupabase : MfaPanelFirebase;

/** Marca o salvamento em lote; nenhuma palavra-chave de regra tem este formato. */
const ALL_SUGGESTIONS = '*todas*';

interface Props {
  uid: string;
  onClose: () => void;
  /**
   * Lançamentos usados para sugerir regras. Ausente (ex.: modo privacidade)
   * esconde as sugestões, que exibem descrições.
   */
  transactions?: readonly Transaction[] | undefined;
  /** Muda a categoria de lançamentos já registrados, com histórico. Ausente esconde a opção. */
  onRecategorize?: ((ids: string[], category: string) => Promise<void>) | undefined;
}

export default function CategorySettings({ uid, onClose, transactions, onRecategorize }: Props) {
  const { rules: rawRules, loading, addRule, removeRule } = useCategoryRules(uid);
  const {
    categories,
    loading: categoriesLoading,
    addCategory,
    renameCategory,
    deleteCategory,
  } = useCategories(uid);
  // Nomes para as listas de regra: padrão + as criadas pelo usuário.
  const CATEGORIES = useMemo(() => categories.map(c => c.name), [categories]);
  const [managerBusy, setManagerBusy] = useState(false);
  const rules = useMemo(
    () => [...rawRules].sort((a, b) => a.keyword.localeCompare(b.keyword)),
    [rawRules],
  );
  const [keyword,  setKeyword]  = useState('');
  const [category, setCategory] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [suggestionChoices, setSuggestionChoices] = useState<Record<string, string>>({});
  const [applyToPast, setApplyToPast] = useState(true);
  const [savingSuggestion, setSavingSuggestion] = useState<string | null>(null);
  const titleId = useId();
  const suggestionsTitleId = useId();

  const suggestions = useMemo(
    () => (transactions && !loading
      ? suggestCategoryRules(transactions, { existingKeywords: rawRules.map(r => r.keyword) })
      : []),
    [transactions, loading, rawRules],
  );

  // Refs: o listener de Escape lê sempre o valor atual sem re-inscrever a cada
  // render do pai (onClose costuma ser uma arrow inline).
  const onCloseRef  = useRef(onClose);
  const isSavingRef = useRef(isSaving);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => { isSavingRef.current = isSaving || managerBusy; }, [isSaving, managerBusy]);
  // Clique no backdrop só fecha se o mousedown também começou nele (evita fechar
  // ao arrastar uma seleção de texto de dentro de um input para fora do painel).
  const pointerDownOnBackdrop = useRef(false);

  // Escape fecha o modal enquanto estiver montado. Ignorado durante salvamento,
  // composição IME ou quando um filho já tratou a tecla (preventDefault).
  useEffect(() => {
    if (!uid) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      if (isSavingRef.current) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [uid]);

  if (!uid) return null;

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword.trim() || !category) {
      toast.error('Preencha a palavra-chave e selecione uma categoria!');
      return;
    }
    setIsSaving(true);
    try {
      await addRule(keyword.trim().toLowerCase(), category);
      toast.success('Regra criada. Vale para os próximos lançamentos.');
      setKeyword(''); setCategory('');
    } catch (error) {
      logSanitizedFirebaseError('category_settings_save', error);
      toast.error('Não foi possível salvar a regra.');
    } finally {
      setIsSaving(false);
    }
  };

  const clearChoices = (keywords: readonly string[]) => setSuggestionChoices(prev =>
    Object.fromEntries(Object.entries(prev).filter(([key]) => !keywords.includes(key))));

  /** Só o que está sem categoria: o que a pessoa já classificou fica como está. */
  const pastWithoutCategory = (suggestionKeyword: string, chosen: string): string[] => (applyToPast && onRecategorize
    ? similarTransactions(transactions ?? [], suggestionKeyword, chosen)
      .filter(tx => !tx.category?.trim() || tx.category === FALLBACK_CATEGORY)
      // Entrada não é pagamento de fatura, mesmo com o mesmo nome no extrato.
      .filter(tx => !(isIncome(tx.type) && chosen === 'Pagamento de Fatura'))
      .map(tx => tx.id)
    : []);

  const handleAcceptSuggestion = async (suggestionKeyword: string, fallbackCategory?: string) => {
    const chosen = suggestionChoices[suggestionKeyword] ?? fallbackCategory ?? '';
    if (!chosen) {
      toast.error('Escolha a categoria antes de criar a regra.');
      return;
    }
    setSavingSuggestion(suggestionKeyword);
    setIsSaving(true);
    try {
      const past = pastWithoutCategory(suggestionKeyword, chosen);
      await addRule(suggestionKeyword, chosen);
      if (past.length > 0 && onRecategorize) {
        try {
          await onRecategorize(past, chosen);
          toast.success(`Regra criada e ${past.length === 1 ? '1 lançamento classificado' : `${past.length} lançamentos classificados`} em ${chosen}.`);
        } catch (error) {
          logSanitizedFirebaseError('transaction_bulk_update', error);
          toast.error('A regra foi criada, mas os lançamentos antigos não mudaram. Use a seleção em lote em Movimentações.');
        }
      } else {
        toast.success('Regra criada. Vale para os próximos lançamentos.');
      }
      clearChoices([suggestionKeyword]);
    } catch (error) {
      logSanitizedFirebaseError('category_settings_save', error);
      toast.error('Não foi possível salvar a regra.');
    } finally {
      setSavingSuggestion(null);
      setIsSaving(false);
    }
  };

  const prefillOf = (suggested: string | undefined) => (suggested && CATEGORIES.includes(suggested) ? suggested : undefined);
  const chosenSuggestions = suggestions
    .map(item => ({ keyword: item.keyword, category: suggestionChoices[item.keyword] ?? prefillOf(item.suggestedCategory) ?? '' }))
    .filter(item => item.category !== '');

  /**
   * Cria de uma vez as regras de todas as linhas com categoria. A lista e os
   * lançamentos de cada regra são fixados no toque: criar uma regra muda as
   * sugestões na tela. Uma falha não interrompe as demais.
   */
  const handleAcceptAll = async () => {
    const claimed = new Set<string>();
    const batch = chosenSuggestions.map(item => {
      const past = pastWithoutCategory(item.keyword, item.category).filter(id => !claimed.has(id));
      past.forEach(id => claimed.add(id));
      return { ...item, past };
    });
    if (batch.length === 0) return;
    setSavingSuggestion(ALL_SUGGESTIONS);
    setIsSaving(true);
    const created: string[] = [];
    let classified = 0;
    let pastFailed = false;
    try {
      for (const item of batch) {
        try {
          await addRule(item.keyword, item.category);
          created.push(item.keyword);
        } catch (error) {
          logSanitizedFirebaseError('category_settings_save', error);
          continue;
        }
        if (item.past.length === 0 || !onRecategorize) continue;
        try {
          await onRecategorize(item.past, item.category);
          classified += item.past.length;
        } catch (error) {
          logSanitizedFirebaseError('transaction_bulk_update', error);
          pastFailed = true;
        }
      }
      clearChoices(created);
      const rulesText = created.length === 1 ? '1 regra criada' : `${created.length} regras criadas`;
      const failed = batch.length - created.length;
      if (created.length === 0) toast.error('Não foi possível salvar as regras.');
      else if (failed > 0) toast.error(`${rulesText}. ${failed === 1 ? 'Uma regra não foi salva e continua' : `${failed} regras não foram salvas e continuam`} na lista.`);
      else if (pastFailed) toast.error(`${rulesText}, mas parte dos lançamentos antigos não mudou. Use a seleção em lote em Movimentações.`);
      else if (classified > 0) toast.success(`${rulesText} e ${classified === 1 ? '1 lançamento classificado' : `${classified} lançamentos classificados`}.`);
      else toast.success(`${rulesText}. ${created.length === 1 ? 'Vale' : 'Valem'} para os próximos lançamentos.`);
    } finally {
      setSavingSuggestion(null);
      setIsSaving(false);
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      await removeRule(ruleId);
      toast.success('Regra desativada.');
    } catch (error) {
      logSanitizedFirebaseError('category_settings_delete', error);
      toast.error('Falha ao apagar.');
    }
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/60 backdrop-blur-sm p-4 animate-in fade-in duration-200"
      onMouseDown={(e) => { pointerDownOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        const startedOnBackdrop = pointerDownOnBackdrop.current;
        pointerDownOnBackdrop.current = false;
        if (e.target !== e.currentTarget || !startedOnBackdrop || isSaving || managerBusy) return;
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-quantum-card w-full max-w-2xl rounded-xl overflow-hidden shadow-2xl border border-quantum-border zoom-in-95 flex flex-col max-h-[90vh]"
      >

        <div className="flex items-center justify-between p-4 border-b border-quantum-border">
          <div className="flex items-center gap-4">
            <div className="p-2 bg-quantum-bgSecondary text-quantum-fgMuted rounded-xl border border-quantum-border">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h2 id={titleId} className="text-lg font-semibold text-quantum-fg">Categorias e regras</h2>
              <p className="text-sm text-quantum-fgMuted font-medium mt-1">Suas categorias e as regras automáticas para novas movimentações</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary rounded-xl transition-colors">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 space-y-6">

          <CategoryManager
            categories={categories}
            loading={categoriesLoading}
            addCategory={addCategory}
            renameCategory={renameCategory}
            deleteCategory={deleteCategory}
            onBusyChange={setManagerBusy}
          />

          <div className="bg-quantum-card rounded-xl p-4 border border-quantum-border">
            <h3 className="text-sm font-semibold text-quantum-fg mb-4 flex items-center gap-2">
              <Plus className="w-4 h-4 text-quantum-fgMuted" /> Nova Regra
            </h3>

            <form onSubmit={(e) => void handleSaveRule(e)} className="grid grid-cols-1 md:grid-cols-12 gap-4">
              <div className="md:col-span-5 relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Tag className="w-4 h-4 text-quantum-fgMuted" />
                </div>
                <input
                  type="text" value={keyword} onChange={e => setKeyword(e.target.value)}
                  placeholder="Ex: uber, ifood, netflix..."
                  className="w-full pl-10 pr-4 py-3 bg-quantum-bg border border-quantum-border rounded-lg text-quantum-fg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors placeholder:text-quantum-fgMuted"
                />
              </div>

              <div className="md:col-span-4">
                <select aria-label="Categoria da regra" value={category} onChange={e => setCategory(e.target.value)}
                  className="w-full px-4 py-3 bg-quantum-bg border border-quantum-border rounded-lg text-quantum-fg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-colors appearance-none cursor-pointer">
                  <option value="" className="text-quantum-fgMuted">Selecionar Categoria...</option>
                  {CATEGORIES.map(cat => (
                    <option key={cat} value={cat} className="bg-quantum-card text-quantum-fg">{cat}</option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <button type="submit" disabled={isSaving}
                  className="w-full h-full flex items-center justify-center gap-2 bg-quantum-accent hover:bg-quantum-accent disabled:opacity-50 disabled:cursor-not-allowed text-[var(--q-on-accent)] text-sm font-semibold rounded-xl transition-colors py-3 md:py-0">
                  {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Adicionar'}
                </button>
              </div>
            </form>
          </div>

          {suggestions.length > 0 && (
            <section aria-labelledby={suggestionsTitleId} className="bg-quantum-card rounded-xl p-4 border border-quantum-border">
              <h3 id={suggestionsTitleId} className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
                <Lightbulb className="w-4 h-4 text-quantum-fgMuted" aria-hidden="true" /> Sugestões para o que caiu em Diversos
              </h3>
              <p className="text-xs text-quantum-fgMuted mt-1 mb-4">
                {onRecategorize
                  ? 'Descrições que se repetem sem categoria. Escolha a categoria de cada uma e toque em criar: só escolher não salva.'
                  : 'Descrições que se repetem sem categoria. A regra vale para os próximos lançamentos; para reclassificar os que já existem, use a seleção em lote em Movimentações.'}
              </p>
              {onRecategorize && (
                <label className="mb-4 flex min-h-[44px] items-center gap-2 text-sm text-quantum-fg">
                  <input type="checkbox" checked={applyToPast} onChange={e => setApplyToPast(e.target.checked)} />
                  Classificar também os lançamentos antigos que estão em Diversos
                </label>
              )}
              <ul className="space-y-3" data-testid="category-rule-suggestions">
                {suggestions.map(suggestion => {
                  const prefill = prefillOf(suggestion.suggestedCategory);
                  const value = suggestionChoices[suggestion.keyword] ?? prefill ?? '';
                  const isThisSaving = savingSuggestion === suggestion.keyword;
                  return (
                    <li key={suggestion.keyword} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center bg-quantum-bg border border-quantum-border rounded-xl p-3">
                      <div className="md:col-span-5 min-w-0">
                        <p className="text-sm font-semibold text-quantum-fg truncate" title={suggestion.example}>{suggestion.example}</p>
                        <p className="text-xs text-quantum-fgMuted">
                          {suggestion.uncategorizedCount} lançamentos · regra: <span className="font-mono">{suggestion.keyword}</span>
                        </p>
                      </div>
                      <div className="md:col-span-4">
                        <select
                          aria-label={`Categoria para ${suggestion.example}`}
                          value={value}
                          onChange={e => setSuggestionChoices(prev => ({ ...prev, [suggestion.keyword]: e.target.value }))}
                          className="w-full px-3 py-2 bg-quantum-bg border border-quantum-border rounded-lg text-quantum-fg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 appearance-none cursor-pointer"
                        >
                          <option value="">Escolher categoria...</option>
                          {CATEGORIES.filter(cat => cat !== 'Diversos').map(cat => (
                            <option key={cat} value={cat} className="bg-quantum-card text-quantum-fg">{cat}</option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-3">
                        <button
                          type="button"
                          disabled={isSaving || !value}
                          onClick={() => void handleAcceptSuggestion(suggestion.keyword, prefill)}
                          className="w-full flex items-center justify-center gap-2 bg-quantum-accent hover:bg-quantum-accent disabled:opacity-50 disabled:cursor-not-allowed text-[var(--q-on-accent)] text-sm font-semibold rounded-xl transition-colors py-2 min-h-[44px]"
                        >
                          {isThisSaving ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : 'Criar regra'}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <button
                type="button"
                disabled={isSaving || chosenSuggestions.length === 0}
                onClick={() => void handleAcceptAll()}
                className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-quantum-accent px-4 py-2 text-sm font-semibold text-[var(--q-on-accent)] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingSuggestion === ALL_SUGGESTIONS && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                {savingSuggestion === ALL_SUGGESTIONS ? 'Criando as regras...'
                  : chosenSuggestions.length === 0 ? 'Escolha ao menos uma categoria'
                    : chosenSuggestions.length === 1 ? 'Criar a regra escolhida' : `Criar as ${chosenSuggestions.length} regras escolhidas`}
              </button>
            </section>
          )}

          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
                <Search className="w-4 h-4 text-quantum-accent" /> Regras Ativas ({rules.length})
              </h3>
            </div>


            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 text-quantum-fgMuted">
                <Loader2 className="w-8 h-8 animate-spin text-quantum-fgMuted mb-4" />
                <p className="text-sm font-semibold animate-pulse">Carregando regras...</p>
              </div>
            ) : rules.length === 0 ? (
              <div className="text-center py-12 border border-dashed border-quantum-border rounded-xl bg-quantum-bgSecondary">
                <Tag className="w-10 h-10 text-quantum-fgMuted mx-auto mb-3" />
                <p className="text-sm font-semibold text-quantum-fgMuted">Nenhuma regra definida.</p>
                <p className="text-xs text-quantum-fgMuted mt-1">Crie a sua primeira regra acima.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {rules.map((rule) => (
                  <div key={rule.id} className="group bg-quantum-bg border border-quantum-border hover:border-quantum-border rounded-xl p-3 flex items-center justify-between transition-colors hover:bg-quantum-card">
                    <div className="flex items-center gap-3 overflow-hidden">
                      <span className="px-2 py-1 bg-quantum-bgSecondary text-quantum-fgMuted text-xs font-semibold font-mono rounded-lg border border-quantum-border truncate max-w-[100px]">
                        {rule.keyword}
                      </span>
                      <ArrowRight className="w-3 h-3 text-quantum-fgMuted flex-shrink-0" />
                      <span className="text-sm font-semibold text-quantum-fg truncate">{rule.category}</span>
                    </div>
                    <button
                      onClick={() => void handleDeleteRule(rule.id)}
                      className="p-2 text-quantum-fgMuted hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center"
                      title="Apagar Regra"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {/* ── SMS do cartão ─────────────────────────────────────────────── */}
          {DATA_BACKEND === 'supabase' && uid && (
            <div className="border-t border-quantum-border/50 pt-6">
              <CardSmsPanel uid={uid} />
            </div>
          )}

          {/* ── Segurança da conta (MFA TOTP) ──────────────────────────────── */}
          <div className="border-t border-quantum-border/50 pt-6">
            <MfaPanel />
          </div>

          {/* ── Privacidade e Dados (LGPD) ─────────────────────────────────── */}
          <div className="border-t border-quantum-border/50 pt-6">
            <DataPrivacyPanel uid={uid} />
          </div>

        </div>
      </div>
    </div>
  );
}
