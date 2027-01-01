import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Plus, Trash2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useCategories } from '../../hooks/useCategories';
import { useRecurring } from '../../hooks/useRecurring';
import { BottomSheet } from '../../shared/components/ui/BottomSheet';
import {
  ModuleColumn, ModuleColumns, ModuleEmpty, ModuleHeader, ModuleLoading, ModulePage, SummaryTile, SummaryTiles, moduleCard,
  modulePrimaryButton, moduleSecondaryButton,
} from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import type { Account, CreditCard, RecurringTask, Transaction } from '../../shared/types/transaction';
import { BillForm } from './BillForm';
import { PayBillForm } from './PayBillForm';
import { isOneOff } from '../../lib/recurringSummary';
import { RegisteredBills } from './RegisteredBills';
import { MonthlyDebtView } from './MonthlyDebtView';
import { ReminderCard } from './ReminderCard';
import { BillSuggestions } from './BillSuggestions';
import { readHidden } from '../recurring/hiddenBills';
import { billDetail, billSituation, countLabel, groupBills, shortDate, sumBills, type Bill } from './bills';
import { useBills, type UseBills } from './useBills';
import type { DebtSources } from './useMonthlyDebts';

interface Props {
  uid: string;
  accounts: Account[];
  creditCards: CreditCard[];
  /** Histórico para achar as contas que se repetem (só leitura). */
  transactions?: Transaction[];
  onOpenCards: () => void;
  onOpenDebts: () => void;
  debtSources: DebtSources;
  billsState?: UseBills;
  initialView?: 'mes' | 'meses';
  onLeave?: () => void;
}

type View = 'mes' | 'meses' | 'cadastradas';
type Sheet = { mode: 'new' } | { mode: 'pay'; bill: Bill } | { mode: 'delete'; id: string; description: string; once: boolean } | null;

const VIEWS: ReadonlyArray<{ id: View; label: string }> = [
  { id: 'mes', label: 'Este mês' },
  { id: 'meses', label: 'Mês a mês' },
  { id: 'cadastradas', label: 'Contas cadastradas' },
];

const TONE: Record<Bill['status'], string> = {
  atrasada: 'text-[var(--q-badge-danger-fg)]',
  a_conferir: 'text-[var(--q-badge-warning-fg)]',
  a_vencer: 'text-quantum-fgMuted',
  paga: 'text-[var(--q-badge-success-fg)]',
};
const PAYING_ACCOUNTS: ReadonlySet<Account['type']> = new Set(['corrente', 'poupanca', 'investimento']);
const iconButton = 'grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent';

export default function BillsPage({ uid, accounts, creditCards, transactions, onOpenCards, onOpenDebts, debtSources, billsState, initialView = 'mes', onLeave }: Props) {
  const ownRead = useBills(billsState ? '' : uid);
  const { bills, loading, failed, refresh, pay, undo } = billsState ?? ownRead;
  const { recurringTasks, loading: tasksLoading, error: tasksError, addRecurring, updateRecurring, removeRecurring } = useRecurring(uid);
  const [view, setView] = useState<View>(initialView);
  // A escolha feita em Hoje vale só para esta visita.
  useEffect(() => onLeave, []);
  const { categories } = useCategories(uid);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState('');
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const today = todayLocalISO();
  const groups = useMemo(() => groupBills(bills), [bills]);
  const payingAccounts = useMemo(() => accounts.filter(a => PAYING_ACCOUNTS.has(a.type)), [accounts]);
  const categoryNames = useMemo(
    () => categories.filter(c => c.isActive && c.type !== 'entrada').map(c => c.name), [categories]);
  const activeCards = useMemo(() => creditCards.filter(c => c.active), [creditCards]);
  const close = () => setSheet(null);

  // As outras partes da tela também ocultam contas: relê ao voltar para Este mês.
  useEffect(() => { if (view === 'mes') setHidden(readHidden()); }, [view]);

  const run = async (key: string, action: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await action();
      toast.success(done);
      close();
    } catch {
      toast.error('Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy('');
    }
  };

  const row = (bill: Bill) => {
    const manual = bill.kind !== 'cartao' && !bill.autoPost;
    return (
      <li key={bill.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-quantum-border px-4 py-3 first:border-t-0">
        <div className="min-w-0 flex-1 basis-40">
          <p className="text-sm font-medium text-quantum-fg [overflow-wrap:anywhere]">{bill.description}</p>
          <p className={`mt-0.5 text-[13px] font-medium ${TONE[bill.status]}`}>{billSituation(bill, today)}</p>
          <p className="mt-0.5 text-xs text-quantum-fgMuted">
            {bill.status === 'a_vencer' || bill.status === 'atrasada' ? `${shortDate(bill.dueDate)} · ` : ''}{billDetail(bill)}
          </p>
        </div>
        <p className="ml-auto text-right text-[15px] font-semibold tabular-nums text-quantum-fg">{formatBRL(bill.amountCents)}</p>
        <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-end empty:hidden">
          {manual && bill.status !== 'paga' && (
            <button type="button" onClick={() => setSheet({ mode: 'pay', bill })} aria-label={`Paguei ${bill.description}, vencimento ${shortDate(bill.dueDate)}`} className={bill.status === 'atrasada' ? modulePrimaryButton : moduleSecondaryButton}>Paguei</button>
          )}
          {bill.kind === 'cartao' && bill.status !== 'paga' && !bill.partial && (
            <button type="button" onClick={onOpenCards} aria-label={`Abrir a fatura de ${bill.description} em Cartões`} className={moduleSecondaryButton}>Ver fatura</button>
          )}
          {bill.canUndo && (
            <button type="button" disabled={busy === bill.key} onClick={() => { void run(bill.key, () => undo(bill), 'Pagamento desfeito.'); }} aria-label={`Desfazer o pagamento de ${bill.description}`} className={moduleSecondaryButton}>
              <Undo2 className="h-4 w-4" aria-hidden="true" /> Desfazer
            </button>
          )}
          {manual && bill.kind === 'conta' && bill.status !== 'paga' && (
            <button type="button" onClick={() => setSheet({ mode: 'delete', id: bill.refId, description: bill.description, once: bill.frequency === 'unica' })} aria-label={`Excluir ${bill.description}, vencimento ${shortDate(bill.dueDate)}`} className={iconButton}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </li>
    );
  };

  const section = (title: string, items: Bill[], testId: string) => items.length > 0 && (
    <section aria-label={title} data-testid={testId} className={`${moduleCard} overflow-hidden`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-quantum-border px-4 py-3">
        <h2 className="text-sm font-semibold text-quantum-fg">{title}</h2>
        <p className="text-[13px] tabular-nums text-quantum-fgMuted">{countLabel(items.length, sumBills(items))}</p>
      </div>
      <ul>{items.map(row)}</ul>
    </section>
  );

  const open = [...groups.late, ...groups.upcoming];

  return (
    <ModulePage>
      <ModuleHeader
        title="Contas a pagar"
        subtitle="O que vence, o que já foi pago e tudo o que se repete."
        icon={CalendarCheck}
        actions={(
          <button type="button" onClick={() => setSheet({ mode: 'new' })} className={modulePrimaryButton}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Nova conta
          </button>
        )}
      />

      <div role="group" aria-label="Parte da tela" className="grid grid-cols-3 gap-1.5 rounded-xl border border-quantum-border bg-quantum-card p-1.5">
        {VIEWS.map(option => (
          <button key={option.id} type="button" aria-pressed={view === option.id} onClick={() => setView(option.id)}
            className={`min-h-11 rounded-lg px-2 text-sm font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
              view === option.id ? 'bg-quantum-accentDim text-quantum-accent' : 'text-quantum-fgMuted hover:text-quantum-fg'
            }`}>
            {option.label}
          </button>
        ))}
      </div>

      {view === 'cadastradas' && (
        <RegisteredBills tasks={recurringTasks} loading={tasksLoading} failed={!!tasksError} accounts={accounts} cards={creditCards}
          {...(transactions ? { transactions } : {})}
          onToggle={async task => { await updateRecurring(task.id, { active: task.active === false }); await refresh(); }}
          onDelete={task => setSheet({ mode: 'delete', id: task.id, description: task.description, once: isOneOff(task) })}
          onTrack={async (task: Omit<RecurringTask, 'id'>) => { const id = await addRecurring(task); await refresh(); return id; }}
          onUntrack={async id => { await removeRecurring(id); await refresh(); }} />
      )}

      {view === 'meses' && (
        <MonthlyDebtView bills={bills} billsLoading={loading} billsFailed={failed} sources={debtSources} onRegister={() => setView('cadastradas')} />
      )}

      {view === 'mes' && failed && (
        <div role="alert" className={`${moduleCard} flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-quantum-fg`}>
          <span>Não foi possível atualizar as contas. A lista pode estar incompleta.</span>
          <button type="button" onClick={() => { void refresh(); }} className={moduleSecondaryButton}>Tentar de novo</button>
        </div>
      )}

      {view === 'mes' && (
        <BillSuggestions uid={uid} sources={debtSources} accounts={accounts} hidden={hidden} onHidden={setHidden}
          onChanged={refresh} onOpenDebts={onOpenDebts} />
      )}

      {view === 'mes' && (loading ? <ModuleLoading label="Carregando contas" /> : (
        <>
          {bills.length > 0 && (
            <SummaryTiles columns={2} testId="contas-resumo">
              <SummaryTile label="Atrasado" value={formatBRL(sumBills(groups.late))} tone={groups.late.length ? 'red' : 'default'} mono />
              <SummaryTile label="A pagar nos próximos 35 dias" value={formatBRL(sumBills(open))} hint={groups.late.length ? 'Inclui o atrasado' : undefined} mono />
            </SummaryTiles>
          )}
          <ModuleColumns>
            <ModuleColumn>
              {section('Atrasadas', groups.late, 'contas-atrasadas')}
              {section('Para conferir', groups.check, 'contas-conferir')}
            </ModuleColumn>
            <ModuleColumn>
              {section('A vencer', groups.upcoming, 'contas-a-vencer')}
              {section('Pagas neste mês', groups.paid, 'contas-pagas')}
            </ModuleColumn>
          </ModuleColumns>
          {bills.length === 0 && !failed && (
            <ModuleEmpty icon={CalendarCheck} message="Nenhuma conta para os próximos 35 dias." hint="Cadastre um boleto, o condomínio ou o IPTU. As faturas dos cartões e as parcelas de Dívidas aparecem aqui sozinhas." />
          )}
        </>
      ))}

      {view === 'mes' && <ReminderCard uid={uid} />}

      <BottomSheet open={sheet?.mode === 'new'} onClose={close} title="Nova conta">
        <BillForm categories={categoryNames} categoryGroups={categories} accounts={payingAccounts} cards={activeCards} onDone={close}
          onSave={async task => { await addRecurring(task); await refresh(); }} />
      </BottomSheet>
      <BottomSheet open={sheet?.mode === 'pay'} onClose={close} title="Registrar pagamento">
        {sheet?.mode === 'pay' && (
          <PayBillForm key={sheet.bill.key} bill={sheet.bill} accounts={payingAccounts}
            onPay={async input => { await pay(sheet.bill, input); toast.success('Pagamento registrado.'); close(); }} />
        )}
      </BottomSheet>
      <BottomSheet open={sheet?.mode === 'delete'} onClose={close} title="Excluir conta?">
        {sheet?.mode === 'delete' && (
          <div className="space-y-4">
            <p className="text-sm text-quantum-fg [overflow-wrap:anywhere]">
              {sheet.once
                ? `${sheet.description} sai da lista.`
                : `${sheet.description} sai da lista em todos os meses, inclusive os atrasados.`}
              {' '}Os pagamentos já registrados continuam em Movimentações.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={close} className={moduleSecondaryButton}>Cancelar</button>
              <button type="button" disabled={busy === sheet.id} className="btn-quantum-danger"
                onClick={() => { const { id } = sheet; void run(id, async () => { await removeRecurring(id); await refresh(); }, 'Conta excluída.'); }}>
                Excluir conta
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </ModulePage>
  );
}
