// src/features/transactions/AccountsManager.tsx
import { useState, useMemo, useId, useCallback, useEffect, useRef } from 'react';
import { Plus, Building2, PiggyBank, TrendingUp, CreditCard, Landmark, Trash2, Wallet, Pencil, Check, X, ClipboardCheck } from 'lucide-react';
import { useAccounts } from '../../hooks/useAccounts';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import Decimal from 'decimal.js';
import { formatCurrency } from '../../utils/formatters';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { toCentavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { DATA_BACKEND } from '../../shared/config/backend';
import ReconcileAccountDialog from './ReconcileAccountDialog';
import { computeAccountsNetWorth } from './accountsNetWorth';

// Fechamento do mês só existe no Supabase (RPC reconcile_account), para contas de ativo.
const CAN_RECONCILE = DATA_BACKEND === 'supabase';
const RECONCILABLE_TYPES = new Set<Account['type']>(['corrente', 'poupanca', 'investimento']);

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
  /** Faturas abertas dos cartões (centavos) — passivo, vem do App. */
  cardInvoiceCents?: number;
  /** Saldo restante das dívidas ativas (centavos) — passivo, vem do App. */
  debtsRemainingCents?: number;
}

export default function AccountsManager({ uid, cardInvoiceCents = 0, debtsRemainingCents = 0 }: Props) {
  const { accounts, loadingAccounts, addAccount, updateAccount, removeAccount } = useAccounts(uid);
  const fieldId = useId();
  const [isModalOpen,     setIsModalOpen]     = useState(false);
  const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);
  const [accountToReconcile, setAccountToReconcile] = useState<Account | null>(null);
  const [editingId,       setEditingId]       = useState<string | null>(null);
  const [editName,        setEditName]        = useState('');
  const [editBalance,     setEditBalance]     = useState('');
  const [editDate,        setEditDate]        = useState('');

  const [name,    setName]    = useState('');
  const [type,    setType]    = useState<AccountType>('corrente');
  const [balance, setBalance] = useState('');
  const [openingDate, setOpeningDate] = useState(todayISO);

  const editNameRef = useCallback((node: HTMLInputElement | null) => {
    if (node) node.focus();
  }, []);
  const modalFirstInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isModalOpen) modalFirstInputRef.current?.focus();
  }, [isModalOpen]);

  useEffect(() => {
    if (!isModalOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsModalOpen(false); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isModalOpen]);

  const openEdit = (acc: Account) => {
    setEditingId(acc.id);
    setEditName(acc.name);
    // Edita o saldo de ABERTURA (o de hoje é calculado com os lançamentos).
    setEditBalance(fromCentavos(acc.openingBalance ?? acc.balance).toFixed(2));
    setEditDate(acc.openingDate ?? '');
  };

  const saveEdit = async (acc: Account) => {
    if (!editName.trim()) { setEditingId(null); return; }
    let parsedBalance: number;
    try {
      parsedBalance = fromCentavos(parseNumberInputCents(editBalance));
    } catch {
      // Saldo inválido (ex.: campo vazio): mantém a edição aberta para correção
      // em vez de descartar silenciosamente o nome digitado.
      return;
    }
    try {
      const finalBalance = ['cartao', 'divida'].includes(acc.type) && parsedBalance > 0
        ? -parsedBalance
        : parsedBalance;
      await updateAccount(acc.id, {
        name: editName.trim(),
        balance: finalBalance,
        ...(isIsoDate(editDate) ? { openingDate: editDate } : {}),
      });
    } catch (err) {
      logSanitizedFirebaseError('account_update', err);
    } finally {
      setEditingId(null);
    }
  };

  // Passivos = contas de cartão/dívida + faturas abertas + dívidas ativas.
  // Antes só as contas entravam: com dívida e fatura cadastradas, a tela
  // mostrava passivo zero e patrimônio maior que o real.
  const { totalAtivos, totalPassivos, patrimonioLiquido, passivosExtrasCents } = useMemo(
    () => computeAccountsNetWorth(accounts, cardInvoiceCents, debtsRemainingCents),
    [accounts, cardInvoiceCents, debtsRemainingCents],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !balance) return;

    let parsedBalance: number;
    try {
      parsedBalance = fromCentavos(parseNumberInputCents(balance));
    } catch {
      return;
    }

    try {
      const finalBalance = ['cartao', 'divida'].includes(type) && parsedBalance > 0
        ? -parsedBalance
        : parsedBalance;
      await addAccount({
        name: name.trim(),
        type,
        balance: finalBalance,
        ...(isIsoDate(openingDate) ? { openingDate } : {}),
      });
      setIsModalOpen(false);
      setName('');
      setBalance('');
      setOpeningDate(todayISO());
      setType('corrente');
    } catch (error) {
      logSanitizedFirebaseError('account_create', error);
    }
  };

  const getIcon = (t: string) => {
    switch (t) {
      case 'corrente':    return <Building2   className="text-emerald-500" />;
      case 'poupanca':    return <PiggyBank   className="text-blue-500" />;
      case 'investimento':return <TrendingUp  className="text-purple-500" />;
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
            <h3 className="text-lg font-bold text-quantum-fg mb-2">Apagar "{accountToDelete.name}"?</h3>
            <p className="text-sm text-quantum-fgMuted mb-6">
              Esta ação remove a conta da visão, mas <strong>não apaga</strong> as transações associadas.
            </p>
            <div className="flex justify-end gap-3">
              <button onClick={() => setAccountToDelete(null)}
                className="px-5 py-2.5 rounded-xl font-bold text-quantum-fgMuted hover:bg-slate-100 dark:hover:bg-quantum-bgSecondary transition-colors">
                Cancelar
              </button>
              <button onClick={() => { void removeAccount(accountToDelete.id); setAccountToDelete(null); }}
                className="px-5 py-2.5 rounded-xl font-bold bg-red-600 text-white hover:bg-red-700 transition-colors">
                Apagar
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h2 className="text-xl font-black text-quantum-fg tracking-tight">Suas Contas</h2>
          <p className="text-xs text-quantum-fgMuted dark:text-quantum-fgMuted mt-1">Gerencie seu patrimônio e acompanhe sua evolução real.</p>
        </div>
        <button
          onClick={() => setIsModalOpen(true)}
          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-xl transition-all flex items-center gap-2 shadow-lg shadow-indigo-500/30 hover:scale-105 active:scale-95"
        >
          <Plus className="w-4 h-4" /> Nova Conta
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-quantum-card/50 p-5 rounded-2xl border border-slate-200 dark:border-quantum-border shadow-sm">
          <p className="text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-1">Patrimônio Líquido</p>
          <p className={`text-2xl font-black ${patrimonioLiquido >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {formatCurrency(patrimonioLiquido)}
          </p>
        </div>
        <div className="bg-white dark:bg-quantum-card/50 p-5 rounded-2xl border border-slate-200 dark:border-quantum-border shadow-sm">
          <p className="text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-1">Total de Ativos</p>
          <p className="text-2xl font-black text-quantum-fg">{formatCurrency(totalAtivos)}</p>
        </div>
        <div className="bg-white dark:bg-quantum-card/50 p-5 rounded-2xl border border-slate-200 dark:border-quantum-border shadow-sm">
          <p className="text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-1">Total de Passivos</p>
          <p className="text-2xl font-black text-quantum-fg">{formatCurrency(totalPassivos)}</p>
          {passivosExtrasCents > 0 && (
            <p className="text-[11px] text-quantum-fgMuted mt-1">
              Inclui {formatCurrency(fromCentavos(cardInvoiceCents))} em faturas e {formatCurrency(fromCentavos(debtsRemainingCents))} em dívidas
            </p>
          )}
        </div>
      </div>

      {loadingAccounts ? (
        <div className="text-center py-10 text-quantum-fgMuted animate-pulse font-bold">Carregando contas...</div>
      ) : accounts.length === 0 ? (
        <div className="bg-white dark:bg-quantum-card/30 border-2 border-dashed border-slate-200 dark:border-quantum-border rounded-3xl p-10 text-center">
          <Wallet className="w-12 h-12 mx-auto text-quantum-fg dark:text-slate-700 mb-4" />
          <h3 className="text-lg font-bold text-quantum-fg">Nenhuma conta encontrada</h3>
          <p className="text-sm text-quantum-fgMuted mt-2">Comece adicionando sua conta corrente ou seus investimentos.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {accounts.map(acc => (
            <div key={acc.id} className="bg-white dark:bg-quantum-card/60 p-5 rounded-2xl border border-slate-200 dark:border-quantum-border shadow-sm hover:border-indigo-500/30 transition-colors group relative overflow-hidden">
              <div className={`absolute -right-6 -bottom-6 w-24 h-24 rounded-full blur-2xl opacity-10 pointer-events-none ${
                ['cartao','divida'].includes(acc.type) ? 'bg-red-500' : 'bg-emerald-500'
              }`} />
              <div className="flex justify-between items-start mb-4 relative z-10">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-slate-50 dark:bg-quantum-bgSecondary rounded-xl border border-slate-100 dark:border-quantum-border">
                    {getIcon(acc.type)}
                  </div>
                  <div>
                    {editingId === acc.id ? (
                      <input
                        ref={editNameRef}
                        type="text" value={editName} onChange={e => setEditName(e.target.value)}
                        className="text-sm font-bold bg-transparent border-b border-quantum-accent text-quantum-fg outline-none w-32"
                      />
                    ) : (
                      <h4 className="font-bold text-quantum-fg text-sm leading-tight">{acc.name}</h4>
                    )}
                    <p className="text-[10px] uppercase font-bold text-quantum-fgMuted tracking-wider mt-0.5">{acc.type}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-all">
                  {editingId === acc.id ? (
                    <>
                      <button onClick={() => void saveEdit(acc)} className="p-2.5 md:p-1.5 text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors" title="Salvar"><Check className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setEditingId(null)} className="p-2.5 md:p-1.5 text-quantum-fgMuted hover:text-quantum-fg rounded-lg transition-colors" title="Cancelar"><X className="w-3.5 h-3.5" /></button>
                    </>
                  ) : (
                    <>
                      {CAN_RECONCILE && RECONCILABLE_TYPES.has(acc.type) && acc.openingDate && (
                        <button onClick={() => setAccountToReconcile(acc)} className="p-2.5 md:p-1.5 text-quantum-fgMuted hover:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors" title="Fechar o mês" aria-label={`Fechar o mês de ${acc.name}`}><ClipboardCheck className="w-3.5 h-3.5" /></button>
                      )}
                      <button onClick={() => openEdit(acc)} className="p-2.5 md:p-1.5 text-quantum-fgMuted hover:text-blue-400 hover:bg-blue-500/10 rounded-lg transition-colors" title="Editar"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={() => setAccountToDelete(acc)} className="p-2.5 md:p-1.5 text-quantum-fgMuted hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors" title="Apagar Conta"><Trash2 className="w-4 h-4" /></button>
                    </>
                  )}
                </div>
              </div>
              <div className="relative z-10 mt-2">
                {editingId === acc.id ? (
                  <>
                    <p className="text-xs text-quantum-fgMuted mb-1">Saldo de abertura</p>
                    <input
                      aria-label="Saldo de abertura"
                      type="number" step="0.01" value={editBalance} onChange={e => setEditBalance(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') void saveEdit(acc); if (e.key === 'Escape') setEditingId(null); }}
                      className="text-xl font-black bg-transparent border-b border-quantum-accent text-quantum-fg outline-none w-36"
                    />
                    {acc.openingDate && (
                      <input
                        aria-label="Data do saldo de abertura"
                        type="date" value={editDate} max={todayISO()} onChange={e => setEditDate(e.target.value)}
                        className="block mt-2 text-xs bg-transparent border-b border-quantum-accent text-quantum-fg outline-none"
                      />
                    )}
                  </>
                ) : (
                  <>
                    <p className="text-xs text-quantum-fgMuted mb-1">{acc.openingDate ? 'Saldo hoje' : 'Saldo Atual'}</p>
                    <p className={`text-xl font-black tracking-tight ${acc.balance < 0 ? 'text-red-500 dark:text-red-400' : 'text-quantum-fg'}`}>
                      {formatCurrency(fromCentavos(acc.balance))}
                    </p>
                    {acc.openingDate && acc.openingBalance !== undefined && (
                      <p className="text-[11px] text-quantum-fgMuted mt-1">
                        Abertura: {formatCurrency(fromCentavos(acc.openingBalance))} em {formatIsoDateBR(acc.openingDate)}
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {accountToReconcile && (
        <ReconcileAccountDialog account={accountToReconcile} onClose={() => setAccountToReconcile(null)} />
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-quantum-card/60 backdrop-blur-sm" onClick={() => setIsModalOpen(false)} aria-hidden="true" />
          <div className="bg-white dark:bg-quantum-card w-full max-w-md rounded-3xl p-6 relative z-10 shadow-2xl border dark:border-quantum-border animate-in zoom-in-95 duration-200">
            <h3 className="text-lg font-bold text-quantum-fg mb-6">Nova Conta</h3>
            <form onSubmit={e => void handleSave(e)} className="space-y-4">
              <div>
                <label htmlFor={`${fieldId}-name`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Nome da Instituição</label>
                <input
                  ref={modalFirstInputRef}
                  id={`${fieldId}-name`}
                  type="text" required value={name} onChange={e => setName(e.target.value)}
                  placeholder="Ex: Nubank, Itaú, Binance..."
                  className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none dark:text-quantum-fg"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor={`${fieldId}-type`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Tipo</label>
                  <select
                    id={`${fieldId}-type`}
                    value={type} onChange={e => setType(e.target.value as AccountType)}
                    className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none dark:text-quantum-fg"
                  >
                    <option value="corrente">Conta Corrente</option>
                    <option value="poupanca">Poupança</option>
                    <option value="investimento">Investimento</option>
                    <option value="cartao">Cartão de Crédito</option>
                    <option value="divida">Empréstimo/Dívida</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={`${fieldId}-balance`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Saldo na data</label>
                  <input
                    id={`${fieldId}-balance`}
                    type="number" step="0.01" required value={balance} onChange={e => setBalance(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none dark:text-quantum-fg"
                  />
                </div>
              </div>
              <div>
                <label htmlFor={`${fieldId}-opening-date`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Data do saldo</label>
                <input
                  id={`${fieldId}-opening-date`}
                  type="date" required value={openingDate} max={todayISO()} onChange={e => setOpeningDate(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-quantum-bgSecondary border border-slate-200 dark:border-quantum-border rounded-xl px-4 py-3 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none dark:text-quantum-fg"
                />
                <p className="text-xs text-quantum-fgMuted mt-2">
                  Use o saldo do extrato nesse dia. Lançamentos com data depois dele entram no saldo da conta; os anteriores não contam de novo.
                </p>
              </div>
              <div className="flex justify-end gap-3 mt-8">
                <button type="button" onClick={() => setIsModalOpen(false)} className="px-5 py-2.5 rounded-xl font-bold text-quantum-fgMuted hover:bg-slate-100 dark:hover:bg-quantum-bgSecondary transition-colors text-sm">Cancelar</button>
                <button type="submit" className="px-5 py-2.5 rounded-xl font-bold bg-indigo-600 text-white hover:bg-indigo-700 transition-colors text-sm">Salvar Conta</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
