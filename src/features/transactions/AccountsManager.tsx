import { TEST_MANUAL_CASH } from '../../shared/config/manualCashReview';
// src/features/transactions/AccountsManager.tsx
import { useState, useMemo, useId, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { Plus, Building2, PiggyBank, TrendingUp, CreditCard, Landmark, Trash2, Wallet, Pencil, ClipboardCheck, Loader2, ScrollText, Info } from 'lucide-react';
import { useAccounts } from '../../hooks/useAccounts';
import { useOptionalNavigation } from '../../contexts/NavigationContext';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import Decimal from 'decimal.js';
import { formatCurrency } from '../../utils/formatters';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { toCentavos } from '../../shared/types/money';
import type { Account, Transaction } from '../../shared/types/transaction';
import AccountStatementPanel from './AccountStatementPanel';
import { DATA_BACKEND } from '../../shared/config/backend';
import { FinanceWorkspaceHeader } from './components/FinanceWorkspaceHeader';
import ReconcileAccountDialog from './ReconcileAccountDialog';
import { computeAccountsNetWorth, type AccountsLiabilitiesCoverage } from './accountsNetWorth';
import ManualCashReview from './ManualCashReview';
import StatementBalanceCompare from './StatementBalanceCompare';
import { ModuleEmpty, SummaryTile, SummaryTiles, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

// Fechamento do mês só existe no Supabase (RPC reconcile_account), para contas de ativo.
const CAN_RECONCILE = DATA_BACKEND === 'supabase';
// Investimento informa o saldo na tela Investimentos: lá a diferença é rendimento, não erro.
const RECONCILABLE_TYPES = new Set<Account['type']>(['corrente', 'poupanca']);

/**
 * Lê o valor de um <input type="number">. O navegador sempre entrega esse
 * valor com ponto decimal e sem separador de milhar (ex.: "1500.5"), então ele
 * vai direto para Decimal. Remover os pontos (heurística BRL) transformava
 * R$ 1.500,50 em R$ 150.050,00.
 */
function parseNumberInputCents(raw: string) {
  return toCentavos(new Decimal(raw.trim()));
}

type AccountType = 'corrente' | 'poupanca' | 'investimento' | 'cartao' | 'divida';

/** Hoje em YYYY-MM-DD no fuso do aparelho. */
function todayISO(): string {
  return new Date().toLocaleDateString('sv-SE');
}

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** YYYY-MM-DD → DD/MM/AAAA, sem passar por Date (sem erro de fuso). */
function formatIsoDateBR(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

interface Props {
  uid: string;
  liabilitiesCoverage: AccountsLiabilitiesCoverage;
  /** Faturas abertas dos cartões (centavos) — passivo, vem do App. */
  cardInvoiceCents?: number;
  /** Saldo restante das dívidas ativas (centavos) — passivo, vem do App. */
  debtsRemainingCents?: number;
  /** Bens cadastrados em Patrimônio: entram no patrimônio líquido, não nos saldos. */
  assetsCents?: number;
  /** Lançamentos carregados, para o extrato de cada conta. Sem eles não há extrato. */
  transactions?: readonly Transaction[];
  /**
   * Situação dos lançamentos carregados. Com filtro de categoria ativo ou
   * histórico indisponível o extrato não é montado: o saldo diário sairia errado.
   */
  historyCoverage?: 'loading' | 'unavailable' | 'filtered' | 'partial' | 'complete';
  /** Nomes dos cartões, para o pagamento de fatura no extrato. */
  cards?: ReadonlyArray<{ id: string; name: string }>;
}

const TYPE_LABELS: Partial<Record<Account['type'], string>> = {
  corrente: 'Conta corrente', poupanca: 'Poupança', investimento: 'Investimento',
  cartao: 'Cartão de crédito', divida: 'Dívida',
};

const STATEMENT_TYPES = new Set<Account['type']>(['corrente', 'poupanca', 'investimento']);

export default function AccountsManager({
  uid, liabilitiesCoverage, cardInvoiceCents = 0, debtsRemainingCents = 0, assetsCents = 0, transactions, historyCoverage = 'loading', cards,
}: Props) {
  const { accounts, loadingAccounts, accountsLoadFailed, addAccount, updateAccount, removeAccount, manualCashReviewRevision, accountBalanceSnapshot } = useAccounts(uid, true);
  const navigation = useOptionalNavigation();
  const fieldId = useId();
  const [isModalOpen,     setIsModalOpen]     = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);
  const [accountToReconcile, setAccountToReconcile] = useState<Account | null>(null);
  const [statementAccountId, setStatementAccountId] = useState<string | null>(null);
  /** Conta aberta no formulário para edição; null = formulário de conta nova. */
  const [editing,         setEditing]         = useState<Account | null>(null);
  const [isSaving,        setIsSaving]        = useState(false);
  const [isDeleting,      setIsDeleting]      = useState(false);

  const [name,    setName]    = useState('');
  const [type,    setType]    = useState<AccountType>('corrente');
  const [balance, setBalance] = useState('');
  const [openingDate, setOpeningDate] = useState(todayISO);

  const modalFirstInputRef = useRef<HTMLInputElement>(null);
  const currentDate = todayISO();
  const snapshotDate = accountBalanceSnapshot?.date;
  const calculatedBalance = (acc: Account) => (
    accountBalanceSnapshot && snapshotDate === currentDate && acc.openingDate && acc.openingDate <= snapshotDate
      ? accountBalanceSnapshot.byAccount.get(acc.id) : undefined
  );
  const showTotals = accountBalanceSnapshot === undefined || (
    accountBalanceSnapshot?.completeAccountList === true && snapshotDate === currentDate
    && accounts.every(acc => calculatedBalance(acc) !== undefined)
  );
  const showNetWorth = showTotals && liabilitiesCoverage === 'complete';
  const liabilityStatus = {
    complete: '',
    loading: 'Faturas, dívidas e bens em conferência. Passivos e patrimônio ainda indisponíveis.',
    unavailable: 'Não foi possível obter a confirmação das faturas, das dívidas e dos bens. Passivos e patrimônio indisponíveis.',
    'payment-date': 'Confira a data de pagamento da fatura para ver passivos e patrimônio.',
    history: 'Confira o histórico completo de lançamentos em Movimentações, sem filtros, para ver passivos e patrimônio.',
  }[liabilitiesCoverage];
  const totalsStatus = loadingAccounts ? 'Carregando saldos das contas.'
    : accounts.some(acc => calculatedBalance(acc) !== undefined) ? 'Cobertura parcial dos saldos. Totais não exibidos.'
      : 'Saldos calculados indisponíveis. Totais não exibidos.';

  useEffect(() => {
    if (isModalOpen) modalFirstInputRef.current?.focus();
  }, [isModalOpen]);

  useEffect(() => {
    if (!isModalOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsModalOpen(false); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isModalOpen]);

  const resetForm = () => {
    setEditing(null);
    setName('');
    setBalance('');
    setOpeningDate(todayISO());
    setType('corrente');
  };

  const closeModal = () => {
    setIsModalOpen(false);
    resetForm();
  };

  const openCreate = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const openEdit = (acc: Account) => {
    setEditing(acc);
    setName(acc.name);
    setType(acc.type as AccountType);
    // Edita o saldo de ABERTURA (o de hoje é calculado com os lançamentos).
    setBalance(fromCentavos(acc.openingBalance ?? acc.balance).toFixed(2));
    setOpeningDate(acc.openingDate ?? '');
    setIsModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!accountToDelete) return;
    setIsDeleting(true);
    try {
      await removeAccount(accountToDelete.id);
      toast.success(`Conta "${accountToDelete.name}" excluída.`);
      setAccountToDelete(null);
    } catch (err) {
      logSanitizedFirebaseError('account_delete', err);
      toast.error('Não foi possível excluir a conta. Tente de novo.');
    } finally {
      setIsDeleting(false);
    }
  };

  // Passivos = contas de cartão/dívida + faturas abertas + dívidas ativas.
  // Antes só as contas entravam: com dívida e fatura cadastradas, a tela
  // mostrava passivo zero e patrimônio maior que o real.
  const { totalAtivos, totalPassivos, patrimonioLiquido, passivosExtrasCents } = useMemo(
    () => computeAccountsNetWorth(accounts, cardInvoiceCents, debtsRemainingCents, assetsCents),
    [accounts, cardInvoiceCents, debtsRemainingCents, assetsCents],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !balance || isSaving) return;

    let parsedBalance: number;
    try {
      parsedBalance = fromCentavos(parseNumberInputCents(balance));
    } catch {
      return;
    }

    // Cartão e dívida são passivos: saldo digitado positivo vira negativo.
    const finalBalance = ['cartao', 'divida'].includes(type) && parsedBalance > 0
      ? -parsedBalance
      : parsedBalance;
    const payload = {
      name: name.trim(),
      type,
      balance: finalBalance,
      ...(isIsoDate(openingDate) ? { openingDate } : {}),
    };

    setIsSaving(true);
    try {
      if (editing) {
        await updateAccount(editing.id, payload);
        toast.success('Conta atualizada.');
      } else {
        await addAccount(payload);
      }
      closeModal();
    } catch (error) {
      logSanitizedFirebaseError(editing ? 'account_update' : 'account_create', error);
      toast.error(editing ? 'Não foi possível salvar a conta.' : 'Não foi possível criar a conta.');
    } finally {
      setIsSaving(false);
    }
  };

  const getIcon = (t: string) => {
    switch (t) {
      case 'corrente':    return <Building2   className="text-emerald-500" />;
      case 'poupanca':    return <PiggyBank   className="text-blue-500" />;
      case 'investimento':return <TrendingUp  className="text-quantum-fgMuted" />;
      case 'cartao':      return <CreditCard  className="text-orange-500" />;
      case 'divida':      return <Landmark    className="text-red-500" />;
      default:            return <Wallet      className="text-quantum-fgMuted" />;
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-500">

      {accountToDelete && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-quantum-card w-full max-w-sm rounded-3xl p-6 shadow-2xl border dark:border-quantum-border animate-in zoom-in-95">
            <h2 className="text-lg font-semibold text-quantum-fg mb-2">Excluir a conta "{accountToDelete.name}"?</h2>
            <p className="text-sm text-quantum-fgMuted mb-6">
              Os lançamentos dessa conta <strong>não são apagados</strong>: eles continuam em Movimentações, só que sem conta.
              Os fechamentos de mês dela saem junto. Não dá para desfazer.
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setAccountToDelete(null)} disabled={isDeleting}
                className="px-5 py-2.5 rounded-xl font-semibold text-quantum-fgMuted hover:bg-slate-100 dark:hover:bg-quantum-bgSecondary transition-colors disabled:opacity-60">
                Cancelar
              </button>
              <button onClick={() => void confirmDelete()} disabled={isDeleting}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-60">
                {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Excluir conta
              </button>
            </div>
          </div>
        </div>
      )}

      <FinanceWorkspaceHeader
        title="Contas"
        icon={Wallet}
        description="Acompanhe o saldo das suas contas, os ativos e as obrigações."
        action={(
          <button
            type="button"
            onClick={openCreate}
            className={`${modulePrimaryButton} min-h-11 w-full sm:w-auto`}
          >
            <Plus aria-hidden="true" className="h-4 w-4" /> Nova Conta
          </button>
        )}
      />

      {TEST_MANUAL_CASH && CAN_RECONCILE && uid && (
        <section className={`${moduleCard} p-4`} aria-label="Conferência de caixa">
          {manualCashReviewRevision !== undefined && !isSaving && !isDeleting && !accountToReconcile
            ? <ManualCashReview key={JSON.stringify([uid, manualCashReviewRevision])} accounts={accounts} revision={manualCashReviewRevision} />
            : <p role="status">Saldo não confirmado. Aguardando lista completa de contas.</p>}
        </section>
      )}

      <section aria-label="Resumo das contas">
        <SummaryTiles columns={3}>
          <SummaryTile
            label="Patrimônio Líquido"
            value={showNetWorth ? formatCurrency(patrimonioLiquido) : '—'}
            tone={!showNetWorth ? 'default' : patrimonioLiquido >= 0 ? 'green' : 'red'}
            mono
            wideOnMobile
          />
          <SummaryTile label="Total de Ativos" value={showTotals ? formatCurrency(totalAtivos) : '—'} mono
            {...(showTotals && assetsCents > 0 ? { hint: `Inclui ${formatCurrency(fromCentavos(assetsCents))} em bens` } : {})} />
          <SummaryTile
            label="Total de Passivos"
            value={showNetWorth ? formatCurrency(totalPassivos) : '—'}
            mono
            {...(showNetWorth && passivosExtrasCents > 0
              ? { hint: `Inclui ${formatCurrency(fromCentavos(cardInvoiceCents))} em faturas e ${formatCurrency(fromCentavos(debtsRemainingCents))} em dívidas` }
              : {})}
          />
        </SummaryTiles>
      </section>
      {!showTotals && <p role="status" className="text-xs text-quantum-fgMuted">{totalsStatus}</p>}
      {showTotals && !showNetWorth && <p role="status" className="text-xs text-quantum-fgMuted">{liabilityStatus}</p>}

      {loadingAccounts ? (
        <div className="text-center py-10 text-quantum-fgMuted animate-pulse font-semibold">Carregando contas...</div>
      ) : accounts.length === 0 && accountsLoadFailed ? (
        <div role="alert">
          <ModuleEmpty
            icon={Wallet}
            message="Não foi possível carregar suas contas"
            hint="Verifique sua conexão. O que você já cadastrou continua salvo."
            action={<button type="button" onClick={() => window.location.reload()} className="btn-quantum-primary min-h-11 px-4 text-sm">Tentar de novo</button>}
          />
        </div>
      ) : accounts.length === 0 ? (
        <ModuleEmpty
          icon={Wallet}
          message="Nenhuma conta encontrada"
          hint="Comece adicionando sua conta corrente ou seus investimentos."
        />
      ) : (
        <section aria-label="Lista de contas">
          {snapshotDate && accounts.some(acc => calculatedBalance(acc) !== undefined) && (
            <p className="mb-2 text-xs text-quantum-fgMuted">Saldos calculados. Referência: {formatIsoDateBR(snapshotDate)}</p>
          )}
          <ul className={`${moduleCard} divide-y divide-quantum-border`}>
            {accounts.map(acc => {
              const calculated = calculatedBalance(acc);
              const unavailable = accountBalanceSnapshot !== undefined && calculated === undefined;
              const canCompare = acc.type === 'corrente' || acc.type === 'poupanca';
              const hasStatement = transactions && STATEMENT_TYPES.has(acc.type) && !acc.informedOn && acc.openingBalance !== undefined && calculated !== undefined;
              return (
                <li key={acc.id} className="p-4">
                  <div className="flex items-center gap-3">
                    <div className="shrink-0 rounded-xl border border-quantum-border bg-quantum-bgSecondary p-2.5">
                      {getIcon(acc.type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-sm font-semibold leading-tight text-quantum-fg">{acc.name}</h2>
                      <p className="mt-0.5 text-xs text-quantum-fgMuted">
                        {TYPE_LABELS[acc.type] ?? acc.type}{acc.informedOn && `, saldo informado em ${formatIsoDateBR(acc.informedOn)}`}
                      </p>
                    </div>
                    {unavailable
                      ? <p className="shrink-0 text-sm font-semibold text-quantum-fgMuted">Indisponível</p>
                      : (
                        <p className={`shrink-0 text-lg font-semibold tabular-nums tracking-tight ${(calculated ?? acc.balance) < 0 ? 'text-red-500 dark:text-red-400' : 'text-quantum-fg'}`}>
                          {formatCurrency(fromCentavos(calculated ?? acc.balance))}
                        </p>
                      )}
                  </div>
                  {unavailable && acc.openingDate && acc.openingBalance !== undefined && (
                    <p className="mt-2 text-xs text-quantum-fgMuted">
                      Abertura: {formatCurrency(fromCentavos(acc.openingBalance))} em {formatIsoDateBR(acc.openingDate)}
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-start gap-x-4">
                    {hasStatement && (
                      <button
                        type="button"
                        onClick={() => setStatementAccountId(id => id === acc.id ? null : acc.id)}
                        aria-pressed={statementAccountId === acc.id}
                        aria-label={`Ver extrato de ${acc.name}`}
                        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-quantum-accent"
                      >
                        <ScrollText className="h-4 w-4" aria-hidden="true" /> Ver extrato
                      </button>
                    )}
                    {CAN_RECONCILE && acc.type === 'investimento' && navigation && (
                      <button
                        type="button"
                        onClick={() => navigation.setCurrentPage('investimentos')}
                        aria-label={`Ver rentabilidade de ${acc.name}`}
                        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-quantum-accent"
                      >
                        <TrendingUp className="h-4 w-4" aria-hidden="true" /> Ver rentabilidade
                      </button>
                    )}
                    <details className="min-w-0 open:basis-full">
                      <summary aria-label={`Opções de ${acc.name}`} className="min-h-11 cursor-pointer py-3 text-sm font-medium text-quantum-fgMuted hover:text-quantum-fg">
                        Opções
                      </summary>
                      {!unavailable && acc.openingDate && acc.openingBalance !== undefined && (
                        <p className="mb-2 text-xs text-quantum-fgMuted">
                          Abertura: {formatCurrency(fromCentavos(acc.openingBalance))} em {formatIsoDateBR(acc.openingDate)}
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => openEdit(acc)} aria-label={`Editar ${acc.name}`} className={`${moduleSecondaryButton} min-h-11`}>
                          <Pencil className="h-4 w-4" aria-hidden="true" /> Editar
                        </button>
                        {CAN_RECONCILE && RECONCILABLE_TYPES.has(acc.type) && acc.openingDate && (
                          <button type="button" onClick={() => setAccountToReconcile(acc)} aria-label={`Fechar o mês de ${acc.name}`} className={`${moduleSecondaryButton} min-h-11`}>
                            <ClipboardCheck className="h-4 w-4" aria-hidden="true" /> Fechar o mês
                          </button>
                        )}
                        <button type="button" onClick={() => setAccountToDelete(acc)} aria-label={`Excluir ${acc.name}`} className={`${moduleSecondaryButton} min-h-11`}>
                          <Trash2 className="h-4 w-4" aria-hidden="true" /> Excluir
                        </button>
                      </div>
                      {canCompare && snapshotDate && calculated !== undefined && accountBalanceSnapshot && (
                        <StatementBalanceCompare key={`${uid}:${acc.id}:${accountBalanceSnapshot.revision}`}
                          accountName={acc.name} date={snapshotDate} calculatedCents={calculated} />
                      )}
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(() => {
        const statementAccount = transactions && accounts.find(a => a.id === statementAccountId);
        if (!statementAccount || !transactions) return null;
        const anchor = calculatedBalance(statementAccount);
        if (historyCoverage === 'filtered' || historyCoverage === 'unavailable' || anchor === undefined) {
          return (
            <p role="status" className={`${moduleCard} p-4 text-sm text-quantum-fgMuted`}>
              {historyCoverage === 'filtered'
                ? 'Remova o filtro de categoria em Movimentações para ver o extrato. Com o filtro, o saldo de cada dia sairia errado.'
                : historyCoverage === 'unavailable'
                  ? 'Os lançamentos não carregaram. O extrato volta quando o histórico estiver disponível.'
                  : 'O saldo de hoje desta conta não está confirmado agora. O extrato volta quando o saldo for recalculado.'}
            </p>
          );
        }
        return (
          <AccountStatementPanel
            key={statementAccount.id}
            account={statementAccount}
            todayBalanceCents={anchor}
            accounts={accounts}
            {...(cards ? { cards } : {})}
            transactions={transactions}
            historyComplete={historyCoverage === 'complete'}
            todayISO={currentDate}
            onClose={() => setStatementAccountId(null)}
          />
        );
      })()}

      {accountToReconcile && (
        <ReconcileAccountDialog account={accountToReconcile} onClose={() => setAccountToReconcile(null)} />
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-quantum-card/60 backdrop-blur-sm" onClick={closeModal} aria-hidden="true" />
          <div className="bg-white dark:bg-quantum-card max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl p-4 sm:p-6 relative z-10 shadow-2xl border dark:border-quantum-border animate-in zoom-in-95 duration-200">
            <h2 className="text-lg font-semibold text-quantum-fg mb-6">{editing ? 'Editar conta' : 'Nova Conta'}</h2>
            <form onSubmit={e => void handleSave(e)} className="space-y-4">
              <div>
                <label htmlFor={`${fieldId}-name`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Nome da Instituição</label>
                <input
                  ref={modalFirstInputRef}
                  id={`${fieldId}-name`}
                  type="text" required value={name} onChange={e => setName(e.target.value)}
                  placeholder="Ex: Nubank, Itaú, Binance..."
                  className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-quantum-border focus:outline-none dark:text-quantum-fg"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${fieldId}-type`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Tipo</label>
                  <select
                    id={`${fieldId}-type`}
                    value={type} onChange={e => setType(e.target.value as AccountType)}
                    className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-quantum-border focus:outline-none dark:text-quantum-fg"
                  >
                    <option value="corrente">Conta Corrente</option>
                    <option value="poupanca">Poupança</option>
                    <option value="investimento">Investimento</option>
                    {/* Cartão e dívida têm módulo próprio; só contas antigas desses tipos os mostram. */}
                    {editing?.type === 'cartao' && <option value="cartao">Cartão de Crédito (antigo)</option>}
                    {editing?.type === 'divida' && <option value="divida">Empréstimo/Dívida (antigo)</option>}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${fieldId}-balance`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Saldo na data</label>
                  <input
                    id={`${fieldId}-balance`}
                    type="number" step="0.01" required value={balance} onChange={e => setBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-quantum-border focus:outline-none dark:text-quantum-fg"
                  />
                </div>
              </div>
              <p className="flex items-start gap-1.5 text-xs text-quantum-fgMuted">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Cartão de crédito fica em Cartões, com fatura própria. Empréstimo e financiamento ficam em Dívidas.
              </p>
              <div>
                <label htmlFor={`${fieldId}-opening-date`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Data do saldo</label>
                <input
                  id={`${fieldId}-opening-date`}
                  type="date" required={!editing} value={openingDate} max={todayISO()} onChange={e => setOpeningDate(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-quantum-border focus:outline-none dark:text-quantum-fg"
                />
                <p className="text-xs text-quantum-fgMuted mt-2">
                  Use o saldo do extrato nesse dia. Lançamentos com data depois dele entram no saldo da conta; os anteriores não contam de novo.
                </p>
              </div>
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <button type="button" onClick={closeModal} className="px-5 py-2.5 rounded-xl font-semibold text-quantum-fgMuted hover:bg-slate-100 dark:hover:bg-quantum-bgSecondary transition-colors text-sm">Cancelar</button>
                <button type="submit" disabled={isSaving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold bg-quantum-accent text-[var(--q-on-accent)] hover:bg-quantum-accent transition-colors text-sm disabled:opacity-60">
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  {editing ? 'Salvar alterações' : 'Salvar Conta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
