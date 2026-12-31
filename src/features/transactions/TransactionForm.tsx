import { useState, useEffect, useRef, useCallback, useMemo, useId } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Save, AlertCircle, TrendingDown, TrendingUp,
  Calendar, DollarSign, Tag, FileText, CheckCircle, Plus, CreditCard, Split,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { ALLOWED_CATEGORIES } from '../../shared/schemas/financialSchemas';
import type { Transaction, CreditCard as CreditCardType } from '../../shared/types/transaction';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { formatBRL, fromCentavos, toCentavos } from '../../shared/types/money';
import { isIncome } from '../../utils/transactionUtils';
import { categoriesForDirections, categoryFitsType, categoryTypeLookup, directionLabel } from '../../utils/categoryDirection';
import { useCategories } from '../../hooks/useCategories';
import { normalizeCategoryName, type UserCategory } from '../../shared/schemas/categorySchemas';
import { categoryChipStyle, displayColorOf, displayIconOf, sectionsByGroup } from '../../shared/data/categoryCatalog';
import { todayLocalISO } from '../../shared/lib/txDate';
import { FirestoreService } from '../../shared/services/FirestoreService';
import { splitTransactionSupabase, type SplitPart } from '../../shared/services/supabase/transactionRepoSupabase';
import { SplitTransactionDialog } from './SplitTransactionDialog';
import { canSplitTransaction } from './splitPlan';
import TagInput from './TagInput';
import { removeReceipt, uploadReceipt } from '../../shared/services/supabase/receiptStorage';
import type { Debt } from '../../hooks/useDebts';
import { DebtLinkField, linkPaymentsAndNotify } from '../debts/DebtLinkField';
import { asDebtPayment } from '../debts/debtLinks';
import { DEBT_CATEGORY_NAMES } from '../debts/debtCategories';
import NotesReceiptField, { commitReceiptDraft, type ReceiptDraft } from './NotesReceiptField';

// Observação e comprovante só existem no banco Supabase (colunas e armazenamento grátis).

function formatCurrencyDisplay(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    const cents = toCentavos(raw);
    if (cents <= 0) return null;
    return formatBRL(cents);
  } catch {
    return null;
  }
}

function formatFormMoney(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  return value.toFixed(2).replace('.', ',');
}

/** Categoria que vale para receita e despesa: destino ao trocar o tipo. */
const NEUTRAL_CATEGORY = 'Diversos';

/** Categorias que não dizem o que é o gasto. */
const UNCLASSIFIED = new Set([NEUTRAL_CATEGORY, 'Outros']);

const backdropVariants = { hidden: { opacity: 0 }, visible: { opacity: 1 } };
const panelVariants = {
  hidden:  { opacity: 0, y: 40,  scale: 0.97 },
  visible: { opacity: 1, y: 0,   scale: 1,   transition: { type: 'spring' as const, stiffness: 340, damping: 28 } },
  exit:    { opacity: 0, y: 24,  scale: 0.96, transition: { duration: 0.18 } },
};

// ─── TypeToggle ───────────────────────────────────────────────────────────────
interface TypeToggleProps { value: 'entrada' | 'saida'; onChange: (v: 'entrada' | 'saida') => void }
function TypeToggle({ value, onChange }: TypeToggleProps) {
  return (
    <div className="flex rounded-xl overflow-hidden border border-quantum-border bg-quantum-card/50 p-0.5 gap-0.5">
      {([
        { val: 'saida'   as const, label: 'Despesa', Icon: TrendingDown, active: 'bg-red-500/20 border-red-500/40 text-red-300'           },
        { val: 'entrada' as const, label: 'Receita', Icon: TrendingUp,   active: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' },
      ]).map(({ val, label, Icon, active }) => (
        <button
          key={val} type="button" aria-pressed={value === val} onClick={() => onChange(val)}
          className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors duration-200 border ${value === val ? `${active} shadow-sm` : 'border-transparent text-quantum-fgMuted hover:text-quantum-fg'}`}
        >
          <Icon className="w-4 h-4" />{label}
        </button>
      ))}
    </div>
  );
}

// ─── CategoryPicker ───────────────────────────────────────────────────────────
/** Criada pela pessoa (não é padrão do app nem a categoria antiga de um lançamento). */
function isOwnCategory(category: UserCategory): boolean {
  return !category.isDefault && !(category.id ?? '').startsWith('legacy-');
}

interface CategoryPickerProps {
  value:      string;
  onChange:   (v: string) => void;
  categories: UserCategory[];
  search: string;
  onSearchChange: (value: string) => void;
}
function CategoryPicker({ value, onChange, categories, search, onSearchChange }: CategoryPickerProps) {
  const normalizedSearch = normalizeCategoryName(search);
  const visibleCategories = categories.filter(category =>
    !normalizedSearch || category.normalizedName.includes(normalizedSearch),
  );
  const selectedCategory = categories.find(category => category.name === value);
  const selectedAlreadyVisible = visibleCategories.some(category => category.name === value);
  const displayCategories = selectedCategory && !selectedAlreadyVisible
    ? [selectedCategory, ...visibleCategories]
    : visibleCategories;
  // Separadas por grupo (Casa, Comida e bebida...), como nos apps de finanças:
  // o grupo dá a cor e a ordem, e a categoria é o que fica gravado.
  // Dentro do grupo, as criadas pela pessoa vêm primeiro.
  const groups = sectionsByGroup([
    ...displayCategories.filter(isOwnCategory),
    ...displayCategories.filter(category => !isOwnCategory(category)),
  ]);
  const showGroupTitles = groups.length > 1;

  return (
    <div className="space-y-2">
      <div className="relative">
        <input
          type="search"
          value={search}
          onChange={e => onSearchChange(e.target.value)}
          placeholder="Buscar categoria..."
          aria-label="Buscar categoria"
          className="input-quantum w-full pr-9 text-xs py-2"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            title="Limpar busca de categoria"
            aria-label="Limpar busca de categoria"
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {displayCategories.length > 0 ? (
        <div className="max-h-60 overflow-y-auto pr-1 space-y-2 scrollbar-thin scrollbar-thumb-slate-700 scrollbar-track-transparent">
          {groups.map(({ group, items }) => (
            <div key={group.key} role="group" aria-label={`Grupo: ${group.label}`}>
              {showGroupTitles && (
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-quantum-fgMuted">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ backgroundColor: group.color }} />
                  <span aria-hidden="true">{group.icon}</span>
                  {group.label}
                </p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {items.map(cat => {
                  const isActive = value === cat.name;
                  return (
                    <button
                      key={cat.id ?? cat.normalizedName} type="button" aria-pressed={isActive} onClick={() => onChange(cat.name)}
                      style={categoryChipStyle(displayColorOf(cat))}
                      className={`flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-semibold border text-quantum-fg transition-colors duration-150 ${isActive ? 'ring-2 ring-offset-1 ring-offset-slate-900 ring-white/20 scale-[1.03] shadow-md' : 'opacity-70 hover:opacity-100'}`}
                    >
                      <span aria-hidden="true" className="text-sm leading-none">{displayIconOf(cat)}</span>
                      <span className="truncate">{cat.name}</span>
                      {isActive && <CheckCircle className="w-3 h-3 ml-auto shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-lg border border-quantum-border bg-quantum-bgSecondary px-3 py-4 text-center text-xs text-quantum-fgMuted">
          Nenhuma categoria encontrada.
        </div>
      )}
    </div>
  );
}

// ─── Main Form ────────────────────────────────────────────────────────────────
interface FormData {
  description: string;
  value: string;
  type: 'entrada' | 'saida';
  category: string;
  date: string;
  cardId?: string;
  tags: string[];
  notes: string;
}

interface Props {
  uid: string;
  onSave: (tx: Partial<Transaction>) => Promise<void>;
  editingTransaction: Transaction | null;
  keyboardSuspended?: boolean;
  onCancelEdit: () => void;
  creditCards?: CreditCardType[];
  /** Dívidas da pessoa, para dizer de qual delas é o pagamento. */
  debts?: readonly Debt[];
}

export default function TransactionForm({ uid, onSave, editingTransaction, onCancelEdit, creditCards, debts, keyboardSuspended = false }: Props) {
  const isEditing = Boolean(editingTransaction);
  const fieldId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef);
  const {
    categories,
    loading: loadingCategories,
    error: categoriesError,
    addCategory,
  } = useCategories(uid);

  const [formData, setFormData] = useState<FormData>({
    description: '',
    value:       '',
    type:        'saida',
    category:    ALLOWED_CATEGORIES[0],
    date:        todayLocalISO(),
    tags:        [],
    notes:       '',
  });
  const [receipt, setReceipt] = useState<ReceiptDraft>({ removed: false });
  // Cópia do formulário como foi carregado, para saber se há mudança não salva.
  const [loadedForm, setLoadedForm] = useState<FormData | null>(null);

  const [newCatMode,  setNewCatMode]  = useState(false);
  const [newCatName,  setNewCatName]  = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const newCatRef = useRef<HTMLInputElement>(null);

  const [isSubmitting,     setIsSubmitting]     = useState(false);
  const [error,            setError]            = useState('');
  const [saved,            setSaved]            = useState(false);
  const [installmentMode,  setInstallmentMode]  = useState(false);
  const [installmentCount, setInstallmentCount] = useState(2);
  const descRef = useRef<HTMLInputElement>(null);
  const [debtId, setDebtId] = useState('');
  const [splitOpen, setSplitOpen] = useState(false);
  const splittable = canSplitTransaction(editingTransaction);
  const splitCategoryNames = useMemo(() => {
    const type = editingTransaction && isIncome(editingTransaction.type) ? 'entrada' : 'saida';
    return categories
      .filter(category => category.isActive && (category.type === 'ambos' || category.type === type))
      .map(category => category.name);
  }, [categories, editingTransaction]);
  // Dividir grava direto no banco e fecha o formulário; mudanças não salvas se perderiam.
  const hasUnsavedEdits = isEditing && (
    receipt.removed
    || receipt.file !== undefined
    || (loadedForm !== null && JSON.stringify(formData) !== JSON.stringify(loadedForm))
  );
  const confirmSplit = useCallback(async (parts: SplitPart[]) => {
    if (!editingTransaction?.id) return;
    await splitTransactionSupabase(editingTransaction.id, parts);
    toast.success(`Lançamento dividido em ${parts.length} partes.`);
    onCancelEdit();
  }, [editingTransaction, onCancelEdit]);

  // Trava por tipo: receita só mostra categorias de receita e despesa só de despesa.
  const categoryTypes = useMemo(() => categoryTypeLookup(categories), [categories]);
  const categoryFits = categoryFitsType(formData.category, formData.type, categoryTypes);
  const currentCategoryType = categoryTypes(formData.category);

  const filteredCategories = useMemo(() => {
    const allowed = categoriesForDirections(categories, [formData.type]);

    // Nome antigo, sem tipo conhecido: continua visível para não sumir na edição.
    if (
      formData.category &&
      categoryTypes(formData.category) === undefined &&
      !allowed.some(category => category.name === formData.category)
    ) {
      return [
        ...allowed,
        {
          id: `legacy-${formData.category}`,
          uid,
          name: formData.category,
          normalizedName: formData.category.toLowerCase(),
          type: 'ambos' as const,
          color: '#64748b',
          icon: displayIconOf({ name: formData.category }),
          isDefault: false,
          isActive: true,
        },
      ];
    }

    return allowed;
  }, [categories, categoryTypes, formData.category, formData.type, uid]);

  // Busca sem resultado neste tipo, mas a categoria existe no outro (ex.: "Energia"
  // é despesa e o formulário está em Receita): explica por que ela não aparece.
  // O tipo do lançamento só muda pelo seletor do topo, nunca pela categoria.
  const otherTypeMatches = useMemo(() => {
    const query = normalizeCategoryName(categorySearch);
    if (!query) return [];
    if (filteredCategories.some(category => category.normalizedName.includes(query))) return [];
    return categories
      .filter(category => category.type !== 'ambos' && category.type !== formData.type)
      .filter(category => category.normalizedName.includes(query))
      .slice(0, 3);
  }, [categories, categorySearch, filteredCategories, formData.type]);

  useEffect(() => {
    if (editingTransaction) {
      const cat = editingTransaction.category ?? ALLOWED_CATEGORIES[0];
      const editValue = editingTransaction.value_cents !== undefined
        ? fromCentavos(editingTransaction.value_cents)
        : editingTransaction.value;
      const loaded: FormData = {
        description: editingTransaction.description ?? '',
        value:       formatFormMoney(editValue),
        type:        isIncome(editingTransaction.type) ? 'entrada' : 'saida',
        category:    cat,
        date:        typeof editingTransaction.date === 'string'
          ? editingTransaction.date.substring(0, 10)
          : todayLocalISO(),
        tags:        [...(editingTransaction.tags ?? [])],
        notes:       editingTransaction.notes ?? '',
      };
      setFormData(loaded);
      setLoadedForm(loaded);
      setReceipt({ existingPath: editingTransaction.receiptPath || undefined, removed: false });
    }
  }, [editingTransaction]);

  // Focus the new-category input whenever the inline form opens
  useEffect(() => {
    if (newCatMode && !keyboardSuspended) {
      const t = setTimeout(() => newCatRef.current?.focus(), 60);
      return () => clearTimeout(t);
    }
  }, [newCatMode, keyboardSuspended]);

  useEffect(() => {
    if (keyboardSuspended || newCatMode) return;
    const t = setTimeout(() => {
      const description = descRef.current;
      const active = document.activeElement;
      // Quem já tocou em outro campo continua nele: o foco automático atrasado
      // fazia o valor digitado cair na descrição.
      if (active !== description && active?.matches('input, textarea, select') && description?.form?.contains(active)) return;
      description?.focus();
    }, 120);
    return () => clearTimeout(t);
  }, [keyboardSuspended, newCatMode]);

  useEffect(() => {
    if (keyboardSuspended) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancelEdit(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [keyboardSuspended, onCancelEdit]);

  const setField = useCallback(<K extends keyof FormData>(name: K, val: FormData[K]) => {
    setFormData(prev => ({ ...prev, [name]: val }));
    setError('');
  }, []);

  const handleTypeChange = useCallback((type: 'entrada' | 'saida') => {
    setFormData(prev => {
      if (categoryFitsType(prev.category, type, categoryTypes)) return { ...prev, type };
      // A categoria de antes não serve no outro lado: volta para uma neutra, que a
      // pessoa vê e troca, em vez de cair na primeira da lista sem aviso.
      const fitting = categoriesForDirections(categories, [type]);
      const neutral = fitting.find(category => category.name === NEUTRAL_CATEGORY) ?? fitting[0];
      return { ...prev, type, category: neutral?.name ?? NEUTRAL_CATEGORY };
    });
    setError('');
  }, [categories, categoryTypes]);

  const confirmNewCategory = useCallback(async () => {
    const name = newCatName.trim();
    if (!name) return;
    try {
      const created = await addCategory(name, formData.type);
      setField('category', created.name);
      setCategorySearch('');
      setNewCatName('');
      setNewCatMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar categoria.');
    }
  }, [addCategory, formData.type, newCatName, setField]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) =>
    setField(e.target.name as keyof FormData, e.target.value as FormData[keyof FormData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!formData.description.trim()) {
      setError('A descrição é obrigatória.');
      descRef.current?.focus();
      return;
    }
    let valueCents: ReturnType<typeof toCentavos>;
    try {
      valueCents = toCentavos(formData.value);
    } catch {
      setError('Insira um valor monetario valido.');
      return;
    }

    if (valueCents <= 0) {
      setError('Insira um valor válido maior que zero.');
      return;
    }

    if (!categoryFitsType(formData.category, formData.type, categoryTypes)) {
      setError(`“${formData.category}” é categoria de ${directionLabel(formData.type === 'entrada' ? 'saida' : 'entrada')}. Escolha uma categoria de ${directionLabel(formData.type)}.`);
      return;
    }

    setIsSubmitting(true); setError('');
    try {
      if (installmentMode && !isEditing && formData.type === 'saida') {
        const selectedCard = creditCards?.find(c => c.id === formData.cardId);
        await FirestoreService.createInstallmentGroupWithHistory(uid, {
          description:      formData.description.trim(),
          totalValueCents:  valueCents,
          installmentCount: Math.max(2, Math.min(120, installmentCount)),
          date:             formData.date,
          category:         formData.category,
          ...(formData.cardId ? { cardId: formData.cardId } : {}),
          ...(selectedCard ? { closingDay: selectedCard.closingDay } : {}),
        });
      } else {
        const value = fromCentavos(valueCents);
        const { notes, ...rest } = formData;
        const receiptCommit = await commitReceiptDraft(uid, receipt, uploadReceipt);
        try {
          await onSave({
            ...rest,
            value,
            value_cents: valueCents,
            notes,
            ...(receiptCommit.receiptPath !== undefined ? { receiptPath: receiptCommit.receiptPath } : {}),
          });
        } catch (saveError) {
          if (receiptCommit.uploadedPath) void removeReceipt(receiptCommit.uploadedPath);
          throw saveError;
        }
        // O comprovante antigo fica guardado (privado): a gravação pode estar
        // só na fila, e apagá-lo antes da confirmação perderia o arquivo.
        setReceipt({ existingPath: receiptCommit.receiptPath || undefined, removed: false });
        setLoadedForm(formData);
        // Só depois de salvar: a dívida é abatida com o valor e a data que ficaram.
        const debt = debts?.find(d => d.id === debtId);
        const payment = draft && asDebtPayment(draft);
        if (debt && payment) void linkPaymentsAndNotify(uid, debt, [payment]);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar transação.');
    } finally {
      setIsSubmitting(false);
    }
  };

  /** O lançamento em edição com o que está digitado agora: é o que vai abater a dívida. */
  const draft = useMemo<Transaction | null>(() => {
    if (!editingTransaction?.id) return null;
    try {
      return { ...editingTransaction, type: formData.type, date: formData.date, description: formData.description, value_cents: toCentavos(formData.value) };
    } catch {
      return null;
    }
  }, [editingTransaction, formData.type, formData.date, formData.description, formData.value]);
  const chooseDebt = (id: string) => {
    setDebtId(id);
    // Ainda sem categoria de verdade: já sugere a da dívida, à vista na lista acima.
    const debt = debts?.find(d => d.id === id);
    const name = debt && DEBT_CATEGORY_NAMES[debt.category];
    if (name && UNCLASSIFIED.has(formData.category)) setField('category', name);
  };

  const isReceita     = formData.type === 'entrada';
  const displayAmount = formatCurrencyDisplay(formData.value);
  const descLen       = formData.description.length;

  return (
    <motion.div
      inert={keyboardSuspended}
      variants={backdropVariants} initial="hidden" animate="visible" exit="hidden"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'rgba(2,6,23,0.82)', backdropFilter: 'blur(6px)' }}
      onClick={e => { if (e.target === e.currentTarget) onCancelEdit(); }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${fieldId}-title`}
        variants={panelVariants} initial="hidden" animate="visible" exit="exit"
        className="relative w-full sm:max-w-lg bg-quantum-card border border-quantum-border rounded-t-3xl sm:rounded-2xl shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]"
        style={{ boxShadow: '0 8px 24px rgba(0,0,0,0.24)' }}
        onClick={e => e.stopPropagation()}
      >

        <div className="flex justify-center pt-3 pb-1 sm:hidden">
          <div className="w-10 h-1 rounded-full bg-quantum-border" />
        </div>

        <div className="flex items-center justify-between px-6 pt-5 pb-4">
          <div className="flex items-center gap-3">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${isReceita ? 'bg-emerald-500/15' : 'bg-red-500/15'}`}>
              {isReceita ? <TrendingUp className="w-5 h-5 text-emerald-400" /> : <TrendingDown className="w-5 h-5 text-red-400" />}
            </div>
            <div>
              <h2 id={`${fieldId}-title`} className="text-base font-semibold text-quantum-fg leading-tight">{isEditing ? 'Editar Transação' : 'Nova Transação'}</h2>
              {displayAmount && (
                <span className={`text-sm font-semibold ${isReceita ? 'text-emerald-400' : 'text-red-400'}`}>
                  {isReceita ? '+' : '-'}{displayAmount}
                </span>
              )}
            </div>
          </div>
          <button type="button" onClick={onCancelEdit} aria-label="Fechar formulário" className="w-8 h-8 rounded-lg flex items-center justify-center text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, height: 0, marginBottom: 0 }}
              animate={{ opacity: 1, height: 'auto', marginBottom: 12 }}
              exit={{ opacity: 0, height: 0, marginBottom: 0 }}
              role="alert"
              className="mx-6 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center gap-2.5 text-red-400 text-sm overflow-hidden"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />{error}
            </motion.div>
          )}
        </AnimatePresence>

        <form onSubmit={(e) => void handleSubmit(e)} className="px-6 pb-6 space-y-5">
          <div>
            <span className="block text-xs font-semibold text-quantum-fgMuted mb-2">Tipo</span>
            <TypeToggle value={formData.type} onChange={handleTypeChange} />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-semibold text-quantum-fgMuted mb-2">
              <label htmlFor={`${fieldId}-description`} className="flex items-center gap-1.5"><FileText className="w-3 h-3" /> Descrição</label>
              <span className={descLen > 80 ? 'text-amber-400' : 'text-quantum-fgMuted'}>{descLen}/100</span>
            </div>
            <input ref={descRef} id={`${fieldId}-description`} type="text" name="description" value={formData.description} onChange={handleChange}
              maxLength={100} placeholder="Ex: Supermercado Extra" className="input-quantum w-full" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${fieldId}-value`} className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted mb-2">
                <DollarSign className="w-3 h-3" /> Valor (R$)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-quantum-fgMuted text-sm font-semibold">R$</span>
                <input id={`${fieldId}-value`} type="text" inputMode="decimal" name="value" value={formData.value} onChange={handleChange}
                  placeholder="0,00" className="input-quantum w-full pl-9" />
              </div>
            </div>
            <div>
              <label htmlFor={`${fieldId}-date`} className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted mb-2">
                <Calendar className="w-3 h-3" /> Data
              </label>
              <input id={`${fieldId}-date`} type="date" name="date" value={formData.date} onChange={handleChange} className="input-quantum w-full" />
            </div>
          </div>

          {/* ── Toggle parcelamento (apenas para despesas novas) ──────── */}
          {formData.type === 'saida' && !isEditing && (
            <div>
              <button
                type="button"
                aria-pressed={installmentMode}
                onClick={() => { setInstallmentMode(prev => !prev); setError(''); }}
                className={`flex items-center gap-2 text-xs font-semibold rounded-lg px-3 py-2 border transition-colors w-full ${installmentMode ? 'bg-blue-500/15 border-blue-500/40 text-blue-300' : 'border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary'}`}
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                Parcelado?
                <span className={`ml-auto text-xs font-semibold ${installmentMode ? 'text-blue-300' : 'text-quantum-fgMuted'}`}>
                  {installmentMode ? 'Ativo' : 'Não'}
                </span>
              </button>

              <AnimatePresence initial={false}>
                {installmentMode && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="mt-2 flex items-center gap-3">
                      <label htmlFor={`${fieldId}-installments`} className="text-xs font-semibold text-quantum-fgMuted whitespace-nowrap">
                        Nº de parcelas
                      </label>
                      <input
                        id={`${fieldId}-installments`}
                        type="number"
                        min={2}
                        max={120}
                        value={installmentCount}
                        onChange={e => setInstallmentCount(Math.max(2, Math.min(120, parseInt(e.target.value, 10) || 2)))}
                        className="input-quantum w-24 text-center"
                      />
                      {(() => {
                        try {
                          const cents = toCentavos(formData.value);
                          if (cents > 0 && installmentCount >= 2) {
                            return (
                              <span className="text-xs text-quantum-fgMuted">
                                ≈ {formatBRL(Math.floor(cents / installmentCount))} / parcela
                              </span>
                            );
                          }
                        } catch { /* valor ainda não preenchido */ }
                        return null;
                      })()}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted mb-2">
              <Tag className="w-3 h-3" /> Categoria
              <span className="ml-auto text-quantum-fgMuted normal-case text-xs">
                {loadingCategories ? 'Carregando…' : `${displayIconOf(categories.find(c => c.name === formData.category) ?? { name: formData.category })} ${formData.category}`}
              </span>
            </div>
            <CategoryPicker
              value={formData.category}
              onChange={v => setField('category', v)}
              categories={filteredCategories}
              search={categorySearch}
              onSearchChange={setCategorySearch}
            />
            {!categoryFits && currentCategoryType && currentCategoryType !== 'ambos' && (
              <p role="status" className="mt-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                “{formData.category}” é categoria de {directionLabel(currentCategoryType)} e não vale para {formData.type === 'entrada' ? 'uma receita' : 'uma despesa'}. Escolha uma categoria de {directionLabel(formData.type)} acima.
              </p>
            )}
            {otherTypeMatches.length > 0 && (
              <div className="mt-1.5 space-y-1 rounded-lg border border-quantum-border bg-quantum-bgSecondary px-3 py-2 text-xs text-quantum-fgMuted">
                {otherTypeMatches.map(category => (
                  <p key={category.id ?? category.normalizedName}>
                    “{category.name}” é categoria de {category.type === 'saida' ? 'despesa' : 'receita'} e não aparece {formData.type === 'entrada' ? 'numa receita' : 'numa despesa'}.
                  </p>
                ))}
                <p>Se o lançamento é {formData.type === 'entrada' ? 'uma despesa' : 'uma receita'}, mude o tipo no topo do formulário.</p>
              </div>
            )}
            {categoriesError && (
              <p className="mt-1.5 text-xs text-amber-400">
                Não foi possível carregar categorias salvas. Usando categorias padrão.
              </p>
            )}

            {/* ── Nova categoria inline ──────────────────────────────── */}
            <AnimatePresence initial={false}>
              {newCatMode ? (
                <motion.div
                  key="new-cat-input"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex gap-2 mt-2">
                    <input
                      ref={newCatRef}
                      type="text"
                      value={newCatName}
                      onChange={e => setNewCatName(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter')  { e.preventDefault(); void confirmNewCategory(); }
                        if (e.key === 'Escape') { e.stopPropagation(); setNewCatMode(false); setNewCatName(''); }
                      }}
                      placeholder="Nome da categoria…"
                      aria-label="Nome da nova categoria"
                      maxLength={40}
                      className="input-quantum flex-1 text-xs py-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => void confirmNewCategory()}
                      disabled={!newCatName.trim() || loadingCategories}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Confirmar"
                      aria-label="Criar categoria"
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setNewCatMode(false); setNewCatName(''); }}
                      className="px-2.5 py-1.5 rounded-lg bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted hover:text-quantum-fg transition-colors"
                      title="Cancelar"
                      aria-label="Cancelar nova categoria"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              ) : (
                <motion.button
                  key="new-cat-btn"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  type="button"
                  onClick={() => setNewCatMode(true)}
                  className="mt-1.5 flex items-center gap-1 text-xs text-quantum-accent hover:underline font-semibold"
                >
                  <Plus className="w-3 h-3" /> Nova categoria
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {draft && debts && <DebtLinkField debts={debts} transaction={draft} value={debtId} onChange={chooseDebt} />}

          {!(installmentMode && !isEditing && formData.type === 'saida') && (
            <TagInput
              tags={formData.tags}
              onChange={tags => setField('tags', tags)}
              disabled={isSubmitting}
            />
          )}

          {!(installmentMode && !isEditing && formData.type === 'saida') && (
            <NotesReceiptField
              notes={formData.notes}
              onNotesChange={notes => setFormData(prev => ({ ...prev, notes }))}
              receipt={receipt}
              onReceiptChange={setReceipt}
              receiptEnabled
              disabled={isSubmitting}
            />
          )}

          {isSubmitting && (
            <p role="status" className="text-sm text-quantum-fgMuted">
              Aguardando confirmação. Se a conexão cair, o envio pode demorar.
            </p>
          )}
          {splittable && (
            <div className="space-y-1">
              <button type="button" onClick={() => setSplitOpen(true)} disabled={hasUnsavedEdits}
                className="flex items-center gap-1.5 text-xs font-semibold text-quantum-accent hover:underline disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline">
                <Split className="w-3.5 h-3.5" /> Dividir entre categorias
              </button>
              {hasUnsavedEdits && (
                <p className="text-xs text-quantum-fgMuted">Salve as alterações antes de dividir.</p>
              )}
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onCancelEdit} className="btn-quantum-secondary flex-1 py-3 text-sm">Cancelar</button>
            <button type="submit" disabled={isSubmitting}
              className={`flex-[2] flex items-center justify-center gap-2 py-3 rounded-xl font-semibold text-sm transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed ${saved ? 'bg-emerald-500/20 border border-emerald-500/50 text-emerald-300' : 'btn-quantum-primary'}`}>
              {saved ? (
                <><CheckCircle className="w-4 h-4" /> Salvo!</>
              ) : isSubmitting ? (
                <><span className="w-4 h-4 border-2 border-slate-900/50 border-t-slate-900 rounded-full animate-spin" /> Salvando...</>
              ) : (
                <><Save className="w-4 h-4" /> {isEditing ? 'Atualizar' : 'Salvar'}</>
              )}
            </button>
          </div>

          <p className="text-center text-xs text-quantum-fgMuted -mt-2">
            Pressione <kbd className="px-1 py-0.5 bg-quantum-bgSecondary rounded text-quantum-fgMuted">Esc</kbd> para fechar
          </p>
        </form>
      </motion.div>
      {splitOpen && editingTransaction && (
        <SplitTransactionDialog
          transaction={editingTransaction}
          categoryNames={splitCategoryNames}
          onConfirm={confirmSplit}
          onClose={() => setSplitOpen(false)}
        />
      )}
    </motion.div>
  );
}
