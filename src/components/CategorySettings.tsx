import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import CategoryOptions from '../shared/components/CategoryOptions';
import {
  X, Plus, Trash2, Settings, Tag, Search, Loader2, ArrowRight, Lightbulb, ChevronLeft, ChevronRight,
  LayoutGrid, Wand2, Palette, Bell, ShieldCheck, Lock, Database, Wallet, CreditCard, CalendarClock, Landmark, Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import toast from 'react-hot-toast';
import DataPrivacyPanel from '../features/settings/DataPrivacyPanel';
import MfaPanelSupabase from '../features/settings/MfaPanelSupabase';
import OtherSessionsPanel from '../features/settings/OtherSessionsPanel';
import AppearanceSettings from '../features/settings/AppearanceSettings';
import { ReminderCard } from '../features/bills/ReminderCard';
import { useCategoryRules } from '../hooks/useCategoryRules';
import { useCategories } from '../hooks/useCategories';
import CategoryManager from './CategoryManager';
import { FALLBACK_CATEGORY, suggestCategoryRules } from '../utils/aiCategorize';
import type { Transaction } from '../shared/types/transaction';
import { isIncome } from '../utils/transactionUtils';
import { similarTransactions } from '../features/transactions/ruleFromEdit';
import { ModuleSection, moduleCard, modulePrimaryButton } from '../shared/components/ui/ModuleLayout';

const MfaPanel = MfaPanelSupabase;
const VersionPanel = lazy(() => import('../features/version/VersionPanel'));

/** Marca o salvamento em lote; nenhuma palavra-chave de regra tem este formato. */
const ALL_SUGGESTIONS = '*todas*';

export type SettingsSectionId =
  | 'overview' | 'categorias' | 'regras' | 'aparencia' | 'notificacoes' | 'seguranca' | 'privacidade' | 'dados' | 'versao';

interface SectionDef {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Cor do quadradinho do ícone (fundo + traço), como nos ajustes do celular. */
  tone: string;
  /** Palavras que a busca do menu também encontra. */
  keywords: string;
}

const SECTIONS: readonly SectionDef[] = [
  { id: 'overview', label: 'Visão geral', description: 'Tudo o que dá para ajustar no Quantum, num lugar só.',
    icon: LayoutGrid, tone: 'bg-slate-500/15 text-slate-400', keywords: 'inicio resumo atalhos' },
  { id: 'categorias', label: 'Categorias', description: 'Crie, renomeie ou desative as categorias dos seus lançamentos.',
    icon: Tag, tone: 'bg-blue-500/15 text-blue-400', keywords: 'categoria subcategoria classificar' },
  { id: 'regras', label: 'Regras automáticas', description: 'Palavras que classificam sozinhas os lançamentos novos.',
    icon: Wand2, tone: 'bg-violet-500/15 text-violet-400', keywords: 'regra automatica palavra chave sugestao diversos' },
  { id: 'aparencia', label: 'Aparência', description: 'Tema claro, escuro ou do aparelho, e valores escondidos.',
    icon: Palette, tone: 'bg-amber-500/15 text-amber-400', keywords: 'tema escuro claro modo esconder valores olho' },
  { id: 'notificacoes', label: 'Notificações', description: 'Avisos no celular sobre contas a vencer e extratos parados.',
    icon: Bell, tone: 'bg-rose-500/15 text-rose-400', keywords: 'aviso lembrete push celular notificacao alerta' },
  { id: 'seguranca', label: 'Segurança', description: 'Verificação em duas etapas e acesso nos outros aparelhos.',
    icon: ShieldCheck, tone: 'bg-emerald-500/15 text-emerald-400', keywords: 'senha autenticador mfa totp aparelhos sair' },
  { id: 'privacidade', label: 'Privacidade e IA', description: 'O que você permite fazer com seus dados e o histórico desse uso.',
    icon: Lock, tone: 'bg-sky-500/15 text-sky-400', keywords: 'lgpd consentimento inteligencia artificial historico' },
  { id: 'dados', label: 'Seus dados', description: 'Baixe uma cópia, restaure, apague lançamentos ou exclua a conta.',
    icon: Database, tone: 'bg-orange-500/15 text-orange-400', keywords: 'exportar baixar backup copia restaurar excluir conta apagar' },
  { id: 'versao', label: 'Versão e novidades', description: 'A versão aberta neste aparelho e o que mudou em cada uma.',
    icon: Sparkles, tone: 'bg-teal-500/15 text-teal-400', keywords: 'versao novidades atualizar notas mudancas' },
];

const NAV_GROUPS: readonly { title?: string; ids: readonly SettingsSectionId[] }[] = [
  { ids: ['overview'] },
  { title: 'Organização', ids: ['categorias', 'regras'] },
  { title: 'Preferências', ids: ['aparencia', 'notificacoes'] },
  { title: 'Conta', ids: ['seguranca', 'privacidade', 'dados'] },
  { title: 'Sobre o app', ids: ['versao'] },
];

const sectionById = (id: SettingsSectionId): SectionDef => SECTIONS.find(s => s.id === id) ?? SECTIONS[0]!;

/** Sem acentos e minúsculo: a busca acha "notificacao" e "Notificação". */
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const inputClass =
  'w-full min-h-[44px] px-3 bg-quantum-bg border border-quantum-border rounded-lg text-quantum-fg text-sm focus:outline-none focus:ring-2 focus:ring-quantum-accent/40 transition-colors placeholder:text-quantum-fgMuted';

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
  /** Submódulo aberto ao entrar (ex.: Governança abre direto em Categorias). */
  initialSection?: SettingsSectionId | undefined;
  /** Fecha as configurações e abre outra tela do app. Ausente esconde os atalhos. */
  onNavigate?: ((page: string) => void) | undefined;
}

function SectionIcon({ section, size = 'md' }: { section: SectionDef; size?: 'sm' | 'md' }) {
  const Icon = section.icon;
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-10 w-10 rounded-xl';
  return (
    <span className={`grid ${box} shrink-0 place-items-center ${section.tone}`}>
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'} aria-hidden="true" />
    </span>
  );
}

export default function CategorySettings({
  uid, onClose, transactions, onRecategorize, initialSection, onNavigate,
}: Props) {
  const { rules: rawRules, loading, addRule, removeRule } = useCategoryRules(uid);
  const {
    categories,
    loading: categoriesLoading,
    addCategory,
    updateCategory,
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
  const [ruleFilter, setRuleFilter] = useState('');
  const [navFilter, setNavFilter] = useState('');
  const [section, setSection] = useState<SettingsSectionId>(initialSection ?? 'overview');
  // No celular o menu e o conteúdo não cabem lado a lado: primeiro a lista, depois o detalhe.
  const [mobileView, setMobileView] = useState<'list' | 'detail'>(initialSection ? 'detail' : 'list');
  const titleId = useId();
  const sectionTitleId = useId();
  const suggestionsTitleId = useId();
  const sectionHeadingRef = useRef<HTMLHeadingElement>(null);
  const focusHeadingOnChange = useRef(false);
  const busy = isSaving || managerBusy;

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

  // Quem troca de submódulo pelo menu continua lendo a partir do título novo.
  useEffect(() => {
    if (!focusHeadingOnChange.current) return;
    focusHeadingOnChange.current = false;
    sectionHeadingRef.current?.focus();
  }, [section, mobileView]);

  if (!uid) return null;

  const openSection = (id: SettingsSectionId) => {
    if (busy) return;
    focusHeadingOnChange.current = true;
    setSection(id);
    setMobileView('detail');
  };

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

  // ── Resumo de cada submódulo (Visão geral) ─────────────────────────────────
  const summaryOf = (id: SettingsSectionId): string => {
    switch (id) {
      case 'categorias':
        return categoriesLoading ? 'Carregando…' : `${categories.length} ${categories.length === 1 ? 'categoria' : 'categorias'}`;
      case 'regras': {
        if (loading) return 'Carregando…';
        const base = `${rules.length} ${rules.length === 1 ? 'regra ativa' : 'regras ativas'}`;
        if (suggestions.length === 0) return base;
        return `${base} · ${suggestions.length} ${suggestions.length === 1 ? 'sugestão' : 'sugestões'}`;
      }
      case 'aparencia': return 'Tema e valores escondidos';
      case 'notificacoes': return 'Lembrete de contas no celular';
      case 'seguranca': return 'Duas etapas e outros aparelhos';
      case 'privacidade': return 'Consentimentos e histórico';
      case 'dados': return 'Baixar, restaurar ou apagar';
      case 'versao': return `Versão ${__APP_VERSION__}`;
      default: return '';
    }
  };

  const foldedFilter = fold(navFilter.trim());
  const matchesNav = (s: SectionDef) => foldedFilter === ''
    || fold(`${s.label} ${s.description} ${s.keywords}`).includes(foldedFilter);
  const visibleGroups = NAV_GROUPS
    .map(group => ({ ...group, sections: group.ids.map(sectionById).filter(matchesNav) }))
    .filter(group => group.sections.length > 0);

  const current = sectionById(section);

  // ── Conteúdo de cada submódulo ─────────────────────────────────────────────

  const renderOverview = (): ReactNode => {
    const shortcuts: { page: string; label: string; hint: string; icon: LucideIcon }[] = [
      { page: 'accounts', label: 'Contas', hint: 'Bancos, carteiras e saldos', icon: Wallet },
      { page: 'cards', label: 'Cartões', hint: 'Limites, fechamento e vencimento', icon: CreditCard },
      { page: 'contas-a-pagar', label: 'Contas a pagar', hint: 'Contas fixas e lembretes', icon: CalendarClock },
      { page: 'cofre', label: 'Governança', hint: 'Auditoria e permissões da IA', icon: Landmark },
    ];
    return (
      <div className="space-y-6">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Submódulos">
          {SECTIONS.filter(s => s.id !== 'overview').map(s => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => openSection(s.id)}
                disabled={busy}
                className={`${moduleCard} group flex w-full min-h-[44px] items-center gap-3 p-4 text-left transition-colors hover:bg-quantum-cardHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent disabled:opacity-60`}
              >
                <SectionIcon section={s} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-quantum-fg">{s.label}</span>
                  <span className="block truncate text-xs text-quantum-fgMuted">{summaryOf(s.id)}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-quantum-fgMuted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>

        {onNavigate && (
          <ModuleSection
            icon={ArrowRight}
            iconClassName="text-quantum-fgMuted"
            title="Ajustes que ficam em outras telas"
            description="Contas, cartões e contas a pagar se ajustam onde você usa no dia a dia."
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {shortcuts.map(item => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.page}
                    type="button"
                    disabled={busy}
                    onClick={() => onNavigate(item.page)}
                    className="flex min-h-[44px] items-center gap-3 rounded-xl border border-quantum-border bg-quantum-bg p-3 text-left transition-colors hover:bg-quantum-cardHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent disabled:opacity-60"
                  >
                    <Icon className="h-4 w-4 shrink-0 text-quantum-fgMuted" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium text-quantum-fg">{item.label}</span>
                      <span className="block truncate text-xs text-quantum-fgMuted">{item.hint}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-quantum-fgMuted" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </ModuleSection>
        )}
      </div>
    );
  };

  const renderRules = (): ReactNode => {
    const foldedRule = fold(ruleFilter.trim());
    const shownRules = foldedRule === ''
      ? rules
      : rules.filter(rule => fold(`${rule.keyword} ${rule.category}`).includes(foldedRule));
    return (
      <div className="space-y-4">
        <ModuleSection
          icon={Plus}
          iconClassName="text-violet-400"
          title="Nova Regra"
          description="Quando a descrição tiver esta palavra, o lançamento novo entra na categoria escolhida."
        >
          <form onSubmit={(e) => void handleSaveRule(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-5 relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Tag className="w-4 h-4 text-quantum-fgMuted" aria-hidden="true" />
              </div>
              <input
                type="text" value={keyword} onChange={e => setKeyword(e.target.value)}
                aria-label="Palavra-chave da regra"
                placeholder="Ex: uber, ifood, netflix..."
                className={`${inputClass} pl-10`}
              />
            </div>

            <div className="md:col-span-4">
              <select aria-label="Categoria da regra" value={category} onChange={e => setCategory(e.target.value)}
                className={`${inputClass} appearance-none cursor-pointer`}>
                <option value="" className="text-quantum-fgMuted">Selecionar Categoria...</option>
                <CategoryOptions names={CATEGORIES} categories={categories} optionClassName="bg-quantum-card text-quantum-fg" />
              </select>
            </div>

            <div className="md:col-span-3">
              <button type="submit" disabled={isSaving} className={`${modulePrimaryButton} w-full min-h-[44px]`}>
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Adicionar'}
              </button>
            </div>
          </form>
        </ModuleSection>

        {suggestions.length > 0 && (
          <section aria-labelledby={suggestionsTitleId} className={`${moduleCard} p-4 space-y-3`}>
            <div>
              <h4 id={suggestionsTitleId} className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
                <Lightbulb className="w-4 h-4 text-amber-400" aria-hidden="true" /> Sugestões para o que caiu em Diversos
              </h4>
              <p className="text-xs text-quantum-fgMuted mt-1">
                {onRecategorize
                  ? 'Descrições que se repetem sem categoria. Escolha a categoria de cada uma e toque em criar: só escolher não salva.'
                  : 'Descrições que se repetem sem categoria. A regra vale para os próximos lançamentos; para reclassificar os que já existem, use a seleção em lote em Movimentações.'}
              </p>
            </div>
            {onRecategorize && (
              <label className="flex min-h-[44px] items-center gap-2 text-sm text-quantum-fg">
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
                        className={`${inputClass} appearance-none cursor-pointer`}
                      >
                        <option value="">Escolher categoria...</option>
                        <CategoryOptions
                          names={CATEGORIES.filter(cat => cat !== 'Diversos')}
                          categories={categories}
                          optionClassName="bg-quantum-card text-quantum-fg"
                        />
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="button"
                        disabled={isSaving || !value}
                        onClick={() => void handleAcceptSuggestion(suggestion.keyword, prefill)}
                        className={`${modulePrimaryButton} w-full min-h-[44px]`}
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
              className={`${modulePrimaryButton} min-h-[44px] w-full`}
            >
              {savingSuggestion === ALL_SUGGESTIONS && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {savingSuggestion === ALL_SUGGESTIONS ? 'Criando as regras...'
                : chosenSuggestions.length === 0 ? 'Escolha ao menos uma categoria'
                  : chosenSuggestions.length === 1 ? 'Criar a regra escolhida' : `Criar as ${chosenSuggestions.length} regras escolhidas`}
            </button>
          </section>
        )}

        <ModuleSection
          icon={Search}
          iconClassName="text-violet-400"
          title={`Regras Ativas (${rules.length})`}
          description="Apagar uma regra não muda os lançamentos que ela já classificou."
        >
          {rules.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-quantum-fgMuted" aria-hidden="true" />
              <input
                type="search"
                value={ruleFilter}
                onChange={e => setRuleFilter(e.target.value)}
                aria-label="Buscar regra"
                placeholder="Buscar por palavra ou categoria"
                className={`${inputClass} pl-9`}
              />
            </div>
          )}
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12 text-quantum-fgMuted">
              <Loader2 className="w-8 h-8 animate-spin text-quantum-fgMuted mb-4" />
              <p className="text-sm font-semibold animate-pulse">Carregando regras...</p>
            </div>
          ) : rules.length === 0 ? (
            <div className="text-center py-10 border border-dashed border-quantum-border rounded-xl bg-quantum-bgSecondary">
              <Tag className="w-10 h-10 text-quantum-fgMuted mx-auto mb-3" aria-hidden="true" />
              <p className="text-sm font-semibold text-quantum-fgMuted">Nenhuma regra definida.</p>
              <p className="text-xs text-quantum-fgMuted mt-1">Crie a sua primeira regra acima.</p>
            </div>
          ) : shownRules.length === 0 ? (
            <p className="py-6 text-center text-sm text-quantum-fgMuted">Nenhuma regra com esse texto.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {shownRules.map((rule) => (
                <div key={rule.id} className="group bg-quantum-bg border border-quantum-border rounded-xl p-3 flex items-center justify-between transition-colors hover:bg-quantum-cardHover">
                  <div className="flex items-center gap-3 overflow-hidden">
                    <span className="px-2 py-1 bg-quantum-bgSecondary text-quantum-fgMuted text-xs font-semibold font-mono rounded-lg border border-quantum-border truncate max-w-[120px]">
                      {rule.keyword}
                    </span>
                    <ArrowRight className="w-3 h-3 text-quantum-fgMuted flex-shrink-0" aria-hidden="true" />
                    <span className="text-sm font-semibold text-quantum-fg truncate">{rule.category}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRule(rule.id)}
                    className="p-2 text-quantum-fgMuted hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center"
                    title="Apagar Regra"
                    aria-label={`Apagar regra ${rule.keyword}`}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </ModuleSection>
      </div>
    );
  };

  const renderSection = (): ReactNode => {
    switch (section) {
      case 'categorias':
        return (
          <CategoryManager
            categories={categories}
            loading={categoriesLoading}
            addCategory={addCategory}
            changeGroup={(categoryId, groupKey) => updateCategory(categoryId, { groupKey })}
            renameCategory={renameCategory}
            deleteCategory={deleteCategory}
            onBusyChange={setManagerBusy}
          />
        );
      case 'regras':
        return renderRules();
      case 'aparencia':
        return <AppearanceSettings />;
      case 'notificacoes':
        return (
          <div className="space-y-4">
            <ReminderCard uid={uid} />
            <p className="text-xs text-quantum-fgMuted">
              O mesmo aviso lembra, no máximo uma vez por semana, quando uma conta ou um cartão passa de 7 dias sem lançamento novo.
            </p>
          </div>
        );
      case 'seguranca':
        return (
          <div className="space-y-4">
            <div className={`${moduleCard} p-4`}><MfaPanel /></div>
            <div className={`${moduleCard} p-4 [&>section]:mt-0`}><OtherSessionsPanel /></div>
          </div>
        );
      case 'privacidade':
        return <DataPrivacyPanel uid={uid} part="privacy" />;
      case 'dados':
        return <DataPrivacyPanel uid={uid} part="data" />;
      case 'versao':
        return (
          <Suspense fallback={<p role="status" className="text-sm text-quantum-fgMuted">Carregando…</p>}>
            <VersionPanel />
          </Suspense>
        );
      default:
        return renderOverview();
    }
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-[100] flex items-stretch justify-center bg-quantum-bg/60 backdrop-blur-sm md:items-center md:p-4 animate-in fade-in duration-200"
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
        className="bg-quantum-card flex h-full w-full flex-col overflow-hidden shadow-2xl zoom-in-95 md:h-[min(88vh,800px)] md:max-w-5xl md:rounded-2xl md:border md:border-quantum-border"
      >
        {/* Cabeçalho fixo */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-quantum-border px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted">
              <Settings className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold text-quantum-fg">Configurações</h2>
              <p className="hidden text-xs text-quantum-fgMuted sm:block">Organização, preferências, segurança e seus dados</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações"
            className="grid h-11 w-11 place-items-center rounded-xl text-quantum-fgMuted transition-colors hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          {/* Menu dos submódulos */}
          <nav
            aria-label="Seções das configurações"
            className={`${mobileView === 'detail' ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col overflow-y-auto custom-scrollbar border-quantum-border bg-quantum-bgSecondary/40 p-3 md:w-64 md:border-r`}
          >
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-quantum-fgMuted" aria-hidden="true" />
              <input
                type="search"
                value={navFilter}
                onChange={e => setNavFilter(e.target.value)}
                aria-label="Buscar nas configurações"
                placeholder="Buscar"
                className={`${inputClass} pl-9`}
              />
            </div>
            {visibleGroups.length === 0 && (
              <p className="px-2 py-4 text-sm text-quantum-fgMuted">Nada encontrado.</p>
            )}
            {visibleGroups.map(group => (
              <div key={group.title ?? 'inicio'} className="mb-3">
                {group.title && (
                  <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-quantum-fgMuted">{group.title}</p>
                )}
                <ul className="space-y-0.5">
                  {group.sections.map(s => {
                    const active = s.id === section;
                    const badge = s.id === 'regras' && suggestions.length > 0 ? suggestions.length : null;
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => openSection(s.id)}
                          disabled={busy && !active}
                          aria-current={active ? 'page' : undefined}
                          className={`flex w-full min-h-[44px] items-center gap-3 rounded-[10px] px-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-quantum-accent disabled:opacity-60 ${
                            active
                              ? 'md:bg-quantum-card md:shadow-sm font-semibold text-quantum-fg'
                              : 'font-medium text-quantum-fgMuted hover:bg-quantum-cardHover hover:text-quantum-fg'
                          }`}
                        >
                          <SectionIcon section={s} size="sm" />
                          <span className="min-w-0 flex-1 truncate">{s.label}</span>
                          {badge !== null && (
                            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-400">
                              {badge}
                              <span className="sr-only"> {badge === 1 ? 'sugestão' : 'sugestões'}</span>
                            </span>
                          )}
                          <ChevronRight className="h-4 w-4 shrink-0 text-quantum-fgMuted md:hidden" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          {/* Conteúdo do submódulo */}
          <div
            className={`${mobileView === 'list' ? 'hidden md:block' : 'block'} min-w-0 flex-1 overflow-y-auto custom-scrollbar p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-6`}
          >
            <button
              type="button"
              onClick={() => { if (!busy) setMobileView('list'); }}
              disabled={busy}
              className="mb-3 -ml-2 inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-sm font-medium text-quantum-accent hover:bg-quantum-bgSecondary disabled:opacity-60 md:hidden"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Todas as configurações
            </button>
            <section aria-labelledby={sectionTitleId} className="space-y-5">
              <div className="flex items-start gap-3">
                <SectionIcon section={current} />
                <div className="min-w-0">
                  <h3 id={sectionTitleId} ref={sectionHeadingRef} tabIndex={-1} className="text-xl font-semibold text-quantum-fg focus:outline-none">
                    {current.label}
                  </h3>
                  <p className="text-sm text-quantum-fgMuted">{current.description}</p>
                </div>
              </div>
              {renderSection()}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
