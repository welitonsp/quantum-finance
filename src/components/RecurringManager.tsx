import { DATA_BACKEND } from '../shared/config/backend';
import { parseTxDate, todayLocalISO } from '../shared/lib/txDate';
import { nextPendingRecurringDueDate } from '../features/simulation/recurringDueDate';
import { useState, useMemo, useId } from 'react';
import { Plus, Trash2, Repeat, AlertTriangle, X, CheckCircle2, Pause, Play, Clock, CreditCard as CardIcon } from 'lucide-react';
import { useRecurring } from '../hooks/useRecurring';
import { useCategories } from '../hooks/useCategories';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import { formatCurrency } from '../utils/formatters';
import toast from 'react-hot-toast';
import type { Account, BusinessDayRule, CreditCard, RecurringTask } from '../shared/types/transaction';
import { formatBRL, fromCentavos, toCentavos } from '../shared/types/money';
import { isRecurringIncome, recurringCents, summarizeRecurring } from '../lib/recurringSummary';
import type { Transaction } from '../shared/types/transaction';
import DetectedBillsPanel from '../features/recurring/DetectedBillsPanel';
import {
  ModuleEmpty, ModuleHeader, SummaryTile, SummaryTiles, moduleCard, modulePrimaryButton,
} from '../shared/components/ui/ModuleLayout';
interface Props {
  uid: string;
  /** Contas do usuário: a recorrente pode lançar direto numa conta de ativo. */
  accounts?: Account[];
  /** Cartões do usuário: a despesa fixa pode cair na fatura (só no Supabase). */
  creditCards?: CreditCard[];
  /** Histórico para achar as contas que se repetem (só leitura). Sem ele, o quadro não aparece. */
  transactions?: Transaction[];
}

/** Valor do campo "Onde sai": id da conta, ou `card:<id>` para cartão. */
const CARD_PREFIX = 'card:';

const BUSINESS_DAY_LABEL: Record<BusinessDayRule, string> = {
  nenhum:    'Manter a data',
  postergar: 'Próximo dia útil',
  antecipar: 'Dia útil anterior',
};
const ASSET_ACCOUNT_TYPES = new Set<Account['type']>(['corrente', 'poupanca', 'investimento']);

export default function RecurringManager({ uid, accounts = [], creditCards = [], transactions }: Props) {
  const fieldId = useId();
  const { recurringTasks: allTasks, loading, addRecurring, updateRecurring, removeRecurring } = useRecurring(uid);
  // Conta de uma vez só (início = fim) mora em Contas a pagar, não aqui.
  const recurringTasks = useMemo(() => (allTasks ?? []).filter(t => !t.endDate || t.startDate !== t.endDate), [allTasks]);
  const { categories } = useCategories(uid);
  const today = todayLocalISO();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState('');
  const [limited, setLimited] = useState(false);
  const br = (date: string) => date.split('-').reverse().join('/');
  const categoryNames = useMemo(() => categories.filter(c => c.isActive && c.type !== 'entrada').map(c => c.name), [categories]);
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [itemToDelete,    setItemToDelete]    = useState<RecurringTask | null>(null);
  const [isAddModalOpen,  setIsAddModalOpen]  = useState(false);
  const [isProcessing,    setIsProcessing]    = useState(false);

  const [newDescription, setNewDescription] = useState('');
  const [newValue,       setNewValue]       = useState('');
  const [newCategory,    setNewCategory]    = useState('Moradia');
  const [newFrequency,   setNewFrequency]   = useState<'mensal' | 'anual'>('mensal');
  const [newDueDay,      setNewDueDay]      = useState(1);
  const [newDueMonth,    setNewDueMonth]    = useState(1);
  const [newAccountId,   setNewAccountId]   = useState('');
  const [newDayRule,     setNewDayRule]     = useState<BusinessDayRule>('nenhum');
  const assetAccounts = useMemo(() => accounts.filter(a => ASSET_ACCOUNT_TYPES.has(a.type)), [accounts]);
  const selectedCategory = categoryNames.includes(newCategory) ? newCategory : categoryNames[0] ?? '';
  const accountName = useMemo(() => new Map(accounts.map(a => [a.id, a.name])), [accounts]);
  // O cartão na despesa fixa só existe no banco Supabase.
  const cardsForRecurring = useMemo(
    () => (DATA_BACKEND === 'supabase' ? creditCards.filter(c => c.active) : []),
    [creditCards],
  );
  const cardName = useMemo(() => new Map(creditCards.map(c => [c.id, c.name])), [creditCards]);
  const selectedCard = newAccountId.startsWith(CARD_PREFIX)
    ? cardsForRecurring.find(c => c.id === newAccountId.slice(CARD_PREFIX.length))
    : undefined;

  // Receitas fixas (ex.: salário) não somam no impacto das despesas.
  const resumo = useMemo(() => summarizeRecurring(recurringTasks), [recurringTasks]);
  const itensAtivos = resumo.despesasAtivas + resumo.receitasAtivas;

  const handleAddRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDescription || !newValue) { toast.error('Preencha a descrição e o valor.'); return; }
    if (!selectedCategory) { toast.error('Selecione uma categoria de despesa.'); return; }
    const dated = DATA_BACKEND === 'supabase';
    if (dated && (!startDate || (limited && (!endDate || endDate < startDate)))) return;
    let parsedValue: number;
    try {
      const valueCents = toCentavos(newValue);
      if (valueCents <= 0) { toast.error('Insira um valor válido maior que zero.'); return; }
      parsedValue = fromCentavos(valueCents);
    } catch {
      toast.error('Insira um valor monetário válido.');
      return;
    }
    setIsProcessing(true);
    try {
      await addRecurring({
        description: newDescription,
        value:       parsedValue,
        category:    selectedCategory,
        frequency:   newFrequency,
        dueDay:      dated ? Number(startDate.slice(8)) : newDueDay,
        ...(dated ? { startDate, ...(limited ? { endDate } : {}) } : {}),
        ...(newFrequency === 'anual' ? { dueMonth: dated ? Number(startDate.slice(5, 7)) : newDueMonth } : {}),
        ...(newAccountId.startsWith(CARD_PREFIX)
          ? { accountId: null, cardId: newAccountId.slice(CARD_PREFIX.length) }
          : { accountId: newAccountId || null, ...(dated ? { cardId: null } : {}) }),
        businessDayRule: newDayRule,
        active:      true,
      });
      toast.success('Despesa fixa registrada!');
      setIsAddModalOpen(false);
      setNewDescription(''); setNewValue(''); setNewCategory('Moradia'); setNewFrequency('mensal');
      setStartDate(today); setLimited(false); setEndDate('');
      setNewDueDay(1); setNewDueMonth(1); setNewAccountId(''); setNewDayRule('nenhum');
    } catch (err) {
      logSanitizedFirebaseError('recurring_create', err);
      toast.error('Erro ao salvar a despesa fixa. Tente de novo.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Próxima data em aberto de cada item ativo; mês já lançado não volta a aparecer.
  const dueDates = useMemo(() => {
    const start = parseTxDate(today);
    start.setHours(0, 0, 0, 0);
    const dates = new Map<string, Date>();
    for (const task of recurringTasks ?? []) {
      const date = task.active === false ? null : nextPendingRecurringDueDate(start, task);
      if (date) dates.set(task.id, date);
    }
    return dates;
  }, [recurringTasks, today]);

  const sortedTasks = useMemo(() => {
    const rank = (t: RecurringTask) => {
      if (!t.active) return 2;
      if (t.lastExecutedMonth === thisMonth) return 1;
      return 0;
    };
    const due = (t: RecurringTask) => dueDates.get(t.id)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return [...(recurringTasks ?? [])].sort((a, b) => rank(a) - rank(b) || due(a) - due(b));
  }, [recurringTasks, thisMonth, dueDates]);
  const nextDue = sortedTasks.find(t => dueDates.has(t.id) && !isRecurringIncome(t)) ?? null;

  const handleToggleActive = async (item: RecurringTask) => {
    try {
      await updateRecurring(item.id, { active: !item.active });
      toast.success(item.active ? 'Despesa pausada.' : 'Despesa reativada.');
    } catch (err) {
      logSanitizedFirebaseError('recurring_update', err);
      toast.error('Erro ao atualizar a despesa.');
    }
  };

  const handleDelete = async () => {
    if (!itemToDelete) return;
    try {
      await removeRecurring(itemToDelete.id);
      toast.success('Despesa fixa excluída.');
      setItemToDelete(null);
    } catch (err) {
      logSanitizedFirebaseError('recurring_delete', err);
      toast.error('Erro ao remover a despesa.');
    }
  };

  if (loading) {
    return (
      <div role="status" className="space-y-2 py-12 text-center text-sm text-quantum-fgMuted">
        <div aria-hidden="true" className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-blue-500/30 border-t-blue-500" />
        <p>Carregando despesas fixas...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500 relative z-10 flex flex-col h-full w-full max-w-[1600px] mx-auto pb-12">

      <ModuleHeader
        title="Despesas Fixas"
        subtitle="Contas que se repetem: aluguel, assinaturas, mensalidades."
        icon={Repeat}
        actions={(
          <button type="button" onClick={() => setIsAddModalOpen(true)} className={modulePrimaryButton} title="Nova despesa fixa">
            <Plus aria-hidden="true" className="w-4 h-4" /> Nova despesa fixa
          </button>
        )}
      />

      {nextDue && (
        <div className={`${moduleCard} p-4`} data-testid="proximo-vencimento">
          <p className="text-xs text-quantum-fgMuted">Próximo vencimento</p>
          <p className="mt-1 break-words text-lg font-semibold text-quantum-fg">
            {nextDue.description}, {br(todayLocalISO(dueDates.get(nextDue.id)!)).slice(0, 5)}
            <span className="ml-2 font-mono">{formatBRL(recurringCents(nextDue))}</span>
          </p>
        </div>
      )}

      <SummaryTiles columns={3} testId="recorrentes-resumo">
        <SummaryTile
          label="Por mês"
          value={formatBRL(resumo.despesaMensalCents)}
          tone="red"
          mono
          {...(resumo.receitasAtivas > 0 ? { hint: `+ ${formatBRL(resumo.receitaMensalCents)} em receitas fixas (fora do impacto)` } : {})}
        />
        <SummaryTile label="Por ano" value={formatBRL(resumo.despesaAnualCents)} tone="amber" mono />
        <SummaryTile label="Ativas" value={itensAtivos} tone="blue" wideOnMobile />
      </SummaryTiles>

      <div className={`flex-1 ${moduleCard} overflow-hidden flex flex-col`}>
        <div className="p-4 border-b border-quantum-border flex justify-between items-center">
          <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
            <Repeat aria-hidden="true" className="w-4 h-4 text-blue-400" /> Suas despesas fixas
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar">
          {sortedTasks.length === 0 ? (
            <ModuleEmpty
              icon={Repeat}
              message="Nenhuma despesa fixa registrada."
              hint="Use o botão Nova despesa fixa acima para adicionar."
            />
          ) : (
            <div className="divide-y divide-slate-800/50">
              {sortedTasks.map(item => {
                const period = item.startDate && today < item.startDate ? 'Agendada' : item.endDate && today > item.endDate ? 'Encerrada' : '';
                const executedThisMonth = item.lastExecutedMonth === thisMonth;
                const isActive = item.active !== false;

                return (
                  <div key={item.id} className={`p-5 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 transition-colors group ${isActive ? 'hover:bg-quantum-bgSecondary/30' : 'opacity-60 hover:opacity-80'}`}>
                    <div className="flex items-center gap-4">
                      <div className={`p-2 rounded-xl ${isActive ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-quantum-bgSecondary text-quantum-fgMuted border border-quantum-border'}`}>
                        {isActive ? <CheckCircle2 className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold text-quantum-fg">{item.description}</h3>
                          {isRecurringIncome(item) && (
                            <span className="text-xs font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/25 px-2 py-0.5 rounded-full">
                              Receita
                            </span>
                          )}
                          {isActive && period && <span className="text-xs text-quantum-fgMuted">{period}</span>}
                          {isActive && !period && executedThisMonth && (
                            <span className="text-xs font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <CheckCircle2 className="w-2.5 h-2.5" /> Executado
                            </span>
                          )}
                          {isActive && !period && !executedThisMonth && (
                            <span className="text-xs font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/25 px-2 py-0.5 rounded-full flex items-center gap-1">
                              <Clock className="w-2.5 h-2.5" /> Pendente
                            </span>
                          )}
                          {!isActive && (
                            <span className="text-xs font-semibold bg-quantum-bgSecondary text-quantum-fgMuted border border-quantum-border px-2 py-0.5 rounded-full">
                              Pausado
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-xs font-semibold bg-quantum-bgSecondary text-quantum-fg px-2 py-0.5 rounded border border-quantum-border">{item.category}</span>
                          {item.cardId && cardName.get(item.cardId) && (
                            <span className="text-xs font-semibold bg-violet-500/10 text-violet-400 border border-violet-500/25 px-2 py-0.5 rounded flex items-center gap-1">
                              <CardIcon className="w-3 h-3" aria-hidden="true" /> {cardName.get(item.cardId)}
                            </span>
                          )}
                          <span className="text-xs font-semibold bg-quantum-accent/10 text-quantum-accent border border-quantum-accent/30 px-2 py-0.5 rounded">
                            {item.frequency === 'anual' && item.dueMonth
                              ? `Anual · ${['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][(item.dueMonth - 1)] ?? ''} dia ${item.dueDay}`
                              : item.frequency === 'mensal'
                                ? `Mensal · dia ${item.dueDay}`
                                : item.frequency}
                            {item.startDate && ' · desde ' + br(item.startDate)}
                            {item.endDate && ' até ' + br(item.endDate)}
                            {item.businessDayRule && item.businessDayRule !== 'nenhum'
                              ? ` · ${BUSINESS_DAY_LABEL[item.businessDayRule].toLowerCase()}`
                              : ''}
                            {item.autoPost === false ? ' · você confirma o pagamento' : ''}
                            {item.accountId && accountName.get(item.accountId)
                              ? ` · ${accountName.get(item.accountId)}`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
                      <span className={`font-mono text-base font-semibold ${isRecurringIncome(item) ? 'text-emerald-500' : 'text-quantum-fg'}`}>
                        {isRecurringIncome(item) ? '+ ' : ''}{formatBRL(recurringCents(item))}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => void handleToggleActive(item)}
                          className={`grid h-11 w-11 place-items-center rounded-xl transition-colors ${isActive ? 'text-quantum-fgMuted hover:text-amber-400 hover:bg-amber-500/10' : 'text-quantum-fgMuted hover:text-emerald-400 hover:bg-emerald-500/10'}`}
                          title={isActive ? 'Pausar' : 'Reativar'}
                        >
                          {isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => setItemToDelete(item)}
                          className="grid h-11 w-11 place-items-center text-quantum-fgMuted hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-colors"
                          title="Remover"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {transactions && transactions.length > 0 && (
        <DetectedBillsPanel
          transactions={transactions}
          existingTasks={allTasks ?? []}
          {...(DATA_BACKEND === 'supabase' ? {
            onTrack: (task: Omit<RecurringTask, 'id'>) => addRecurring(task),
            onUntrack: (id: string) => removeRecurring(id),
          } : {})}
        />
      )}

      {/* Modal: Nova Despesa */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-quantum-bg/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-quantum-card border border-quantum-border rounded-3xl w-full max-w-md shadow-2xl max-h-[92dvh] overflow-y-auto animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-quantum-border flex justify-between items-center bg-quantum-bg/50">
              <h3 className="text-sm font-semibold text-quantum-fg">Nova despesa fixa</h3>
              <button onClick={() => setIsAddModalOpen(false)} className="text-quantum-fgMuted hover:text-quantum-fg transition-colors bg-quantum-bgSecondary/50 hover:bg-quantum-bgSecondary p-2 rounded-full">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAddRecurring(e)} className="p-6 space-y-5">
              <div>
                <label htmlFor={`${fieldId}-desc`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Descrição</label>
                <input id={`${fieldId}-desc`} type="text" value={newDescription} onChange={e => setNewDescription(e.target.value)} required placeholder="Ex: Aluguel, Internet..."
                  className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors placeholder:text-quantum-fgMuted" />
              </div>

              <div>
                <label htmlFor={`${fieldId}-value`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Valor Fixo (R$)</label>
                <input id={`${fieldId}-value`} type="text" inputMode="decimal" value={newValue} onChange={e => setNewValue(e.target.value)} required placeholder="0,00"
                  className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 font-mono transition-colors placeholder:text-quantum-fgMuted" />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${fieldId}-cat`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Categoria</label>
                  <select id={`${fieldId}-cat`} value={selectedCategory} onChange={e => setNewCategory(e.target.value)} className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors">
                    {categoryNames.map(c => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${fieldId}-freq`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Frequência</label>
                  <select id={`${fieldId}-freq`} value={newFrequency} onChange={e => setNewFrequency(e.target.value as 'mensal' | 'anual')} className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors">
                    <option value="mensal">Mensal</option>
                    <option value="anual">Anual</option>
                  </select>
                </div>
              </div>

              {DATA_BACKEND === 'supabase' ? (
                <fieldset className="min-w-0 space-y-3">
                  <legend className="text-sm font-semibold text-quantum-fg">Período de cobrança</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="min-w-0 text-xs text-quantum-fgMuted">Primeiro vencimento
                      <input type="date" required max="9999-12-31" value={startDate} onChange={e => setStartDate(e.target.value)} className="w-full min-w-0 rounded-xl border border-quantum-border bg-quantum-bg px-3 py-3 text-sm text-quantum-fg" />
                    </label>
                    {limited && (
                      <label className="min-w-0 text-xs text-quantum-fgMuted">Data final
                        <input type="date" required min={startDate} max="9999-12-31" value={endDate} onChange={e => setEndDate(e.target.value)} className="w-full min-w-0 rounded-xl border border-quantum-border bg-quantum-bg px-3 py-3 text-sm text-quantum-fg" />
                      </label>
                    )}
                  </div>
                  <label className="flex items-center gap-2 text-sm text-quantum-fg">
                    <input type="checkbox" checked={!limited} onChange={e => setLimited(!e.target.checked)} />
                    Sem data final
                  </label>
                  {startDate && <p className="text-xs text-quantum-fgMuted" aria-live="polite">
                    {newFrequency === 'mensal' ? 'Todo mês, dia ' + Number(startDate.slice(8)) : 'Todo ano em ' + br(startDate).slice(0, 5)}
                    {' · a partir de ' + br(startDate)}{limited && endDate && ' até ' + br(endDate) + ' (inclusive)'}.
                    {' '}Ela é lançada sozinha no vencimento; para confirmar cada pagamento, cadastre em Contas a pagar.
                    {' '}Em meses mais curtos, vale o último dia. O ajuste para dia útil respeita o período.
                  </p>}
                  {limited && endDate && endDate < startDate && <p role="alert" className="text-xs text-red-400">A data final deve ser igual ou posterior ao primeiro vencimento.</p>}
                </fieldset>
              ) : (
                <div className={`grid gap-4 ${newFrequency === 'anual' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  <div>
                    <label htmlFor={`${fieldId}-dueday`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Dia de Vencimento</label>
                    <input
                      id={`${fieldId}-dueday`}
                      type="number" min={1} max={31} value={newDueDay}
                      onChange={e => setNewDueDay(Math.min(31, Math.max(1, Number(e.target.value))))}
                      className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors"
                    />
                  </div>
                  {newFrequency === 'anual' && (
                    <div>
                      <label htmlFor={`${fieldId}-duemonth`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Mês de Vencimento</label>
                      <select id={`${fieldId}-duemonth`} value={newDueMonth} onChange={e => setNewDueMonth(Number(e.target.value))} className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors">
                        {['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'].map((m, i) => (
                          <option key={m} value={i + 1}>{m}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${fieldId}-account`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Onde sai</label>
                  <select id={`${fieldId}-account`} value={newAccountId} onChange={e => setNewAccountId(e.target.value)} className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors">
                    <option value="">Sem conta</option>
                    {cardsForRecurring.length > 0 ? (
                      <>
                        <optgroup label="Contas">
                          {assetAccounts.map(a => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </optgroup>
                        <optgroup label="Cartões (cai na fatura)">
                          {cardsForRecurring.map(c => (
                            <option key={c.id} value={CARD_PREFIX + c.id}>{c.name}</option>
                          ))}
                        </optgroup>
                      </>
                    ) : assetAccounts.map(a => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${fieldId}-dayrule`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Fim de semana ou feriado</label>
                  <select id={`${fieldId}-dayrule`} value={newDayRule} onChange={e => setNewDayRule(e.target.value as BusinessDayRule)} className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-4 py-3 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/30 transition-colors">
                    {(Object.keys(BUSINESS_DAY_LABEL) as BusinessDayRule[]).map(r => (
                      <option key={r} value={r}>{BUSINESS_DAY_LABEL[r]}</option>
                    ))}
                  </select>
                </div>
              </div>
              {selectedCard && (
                <p className="-mt-2 flex items-center gap-1.5 text-xs text-quantum-fgMuted" aria-live="polite">
                  <CardIcon className="w-3.5 h-3.5 text-violet-400" aria-hidden="true" />
                  Entra na fatura do {selectedCard.name}: fecha dia {selectedCard.closingDay}, vence dia {selectedCard.dueDay}.
                </p>
              )}

              <div className="pt-4">
                <button type="submit" disabled={isProcessing} className="w-full bg-quantum-accent hover:bg-quantum-accent text-[var(--q-on-accent)] font-semibold py-3.5 rounded-xl transition-colors disabled:opacity-50 active:scale-[0.98]">
                  {isProcessing ? 'Processando...' : 'Salvar despesa fixa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmar Exclusão */}
      {itemToDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-quantum-bg/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-quantum-card border border-quantum-border rounded-3xl w-full max-w-sm p-6 shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center gap-4 mb-4">
              <div className="p-3 bg-red-500/20 text-red-500 rounded-2xl">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-quantum-fg">Excluir despesa fixa?</h3>
                <p className="text-xs text-quantum-fgMuted mt-1">Ação irreversível.</p>
              </div>
            </div>

            <div className="bg-quantum-bg p-4 rounded-xl mb-6 border border-quantum-border">
              <p className="text-sm font-semibold truncate text-quantum-fg">"{itemToDelete.description}"</p>
              <p className="text-xs font-mono text-red-400 mt-1">{formatCurrency(itemToDelete.value_cents !== undefined ? fromCentavos(itemToDelete.value_cents) : itemToDelete.value)}</p>
            </div>

            <div className="flex gap-3">
              <button onClick={() => setItemToDelete(null)} className="flex-1 bg-quantum-bgSecondary hover:bg-slate-700 text-quantum-fg font-semibold py-3 rounded-xl transition-colors">Cancelar</button>
              <button onClick={() => void handleDelete()} className="flex-1 bg-red-600 hover:bg-red-500 text-white font-semibold py-3 rounded-xl transition-colors">Excluir</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
