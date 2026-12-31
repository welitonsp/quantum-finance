import { useEffect, useId, useState } from 'react';
import toast from 'react-hot-toast';
import type { Debt, DebtCategory } from '../../hooks/useDebts';
import { formatBRL } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { asDebtPayment, currentLink, linkBlocker, linkEffect, linkPaymentsToDebt, linkableDebts, type LinkablePayment } from './debtLinks';
import { scoreMatch } from './debtPaymentMatch';
import { DebtPaymentError, undoDebtPayment } from './debtPayments';

const GROUPS: ReadonlyArray<[string, (category: DebtCategory) => boolean]> = [
  ['Financiamentos', c => c === 'financiamento'],
  ['Empréstimos', c => c === 'emprestimo'],
  ['Outras dívidas', c => c !== 'financiamento' && c !== 'emprestimo'],
];

/** Lista das dívidas em aberto, separadas em financiamentos e empréstimos. */
export function DebtSelect({ id, debts, value, onChange, disabled = false, label, isLikely, className }: {
  id?: string;
  debts: readonly Debt[];
  value: string;
  onChange: (debtId: string) => void;
  disabled?: boolean;
  label?: string;
  isLikely?: (debt: Debt) => boolean;
  className?: string;
}) {
  return (
    <select id={id} aria-label={label} value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className={className}>
      <option value="">Não é pagamento de dívida</option>
      {GROUPS.map(([title, fits]) => {
        const items = debts.filter(d => fits(d.category));
        return items.length > 0 && (
          <optgroup key={title} label={title}>
            {items.map(d => <option key={d.id} value={d.id}>{d.name}{isLikely?.(d) ? ' (parece este)' : ''}</option>)}
          </optgroup>
        );
      })}
    </select>
  );
}

/** No formulário do lançamento: diz de qual financiamento ou empréstimo é o pagamento. */
export function DebtLinkField({ debts, transaction, value, onChange }: {
  debts: readonly Debt[];
  /** O lançamento como está no formulário. */
  transaction: Transaction;
  value: string;
  onChange: (debtId: string) => void;
}) {
  const id = useId();
  const [link, setLink] = useState<Awaited<ReturnType<typeof currentLink>> | 'loading' | 'failed'>('loading');
  const transactionId = transaction.id;
  useEffect(() => {
    let active = true;
    currentLink(transactionId).then(
      found => { if (active) setLink(found); },
      () => { if (active) setLink('failed'); },
    );
    return () => { active = false; };
  }, [transactionId]);

  const payment = asDebtPayment(transaction);
  const options = linkableDebts(debts);
  if (!payment) return null;
  if (link === 'conta' || (link !== null && typeof link === 'object')) {
    return (
      <p className="rounded-lg border border-quantum-border bg-quantum-bgSecondary px-3 py-2 text-xs text-quantum-fgMuted">
        {link === 'conta' ? 'Este lançamento já paga uma conta em Contas a pagar.'
          : `Este lançamento já abate ${debts.find(d => d.id === link.debtId)?.name ?? 'uma dívida'}. Para desfazer, abra «Ver pagamentos» em Dívidas.`}
      </p>
    );
  }
  if (options.length === 0) return null;
  const debt = options.find(d => d.id === value);
  const blocker = debt && linkBlocker(debt, payment);
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-semibold text-quantum-fgMuted">É pagamento de financiamento ou empréstimo?</label>
      <DebtSelect id={id} debts={options} value={debt ? value : ''} onChange={onChange} disabled={link !== null}
        isLikely={d => scoreMatch(transaction.description ?? '', payment.valueCents, d) > 0} className="input-quantum w-full" />
      {link === 'failed' && <p role="status" className="mt-1.5 text-xs text-amber-400">Não deu para conferir se este lançamento já abate uma dívida. Abra de novo para tentar.</p>}
      {debt && (blocker
        ? <p role="status" className="mt-1.5 text-xs text-amber-400">{blocker} A dívida não muda.</p>
        : <p role="status" className="mt-1.5 text-xs text-quantum-fgMuted">Ao salvar: {linkEffect(debt, payment.valueCents)}</p>)}
    </div>
  );
}

const pagamentos = (count: number) => (count === 1 ? '1 pagamento' : `${count} pagamentos`);

/** O abatimento que acabou de entrar. Só sai com um toque da pessoa em `undo`. */
export interface DebtLinkReceipt {
  debtName: string;
  /** Ainda há pagamento abatido para desfazer. */
  isOpen: () => boolean;
  /** Tira o aviso com Desfazer, quando outro aviso assume a pergunta. */
  dismissNotice: () => void;
  undo: () => Promise<void>;
}

async function undoAll(uid: string, open: string[]): Promise<void> {
  const id = toast.loading('Desfazendo...');
  try {
    // Do último para o primeiro: cada um devolve o que tirou do saldo.
    for (let paymentId = open.pop(); paymentId !== undefined; paymentId = open.pop()) {
      try {
        await undoDebtPayment(uid, paymentId);
      } catch (err) {
        // Já desfeito em «Ver pagamentos»: segue para o próximo.
        if (err instanceof DebtPaymentError && err.code === 'already_undone') continue;
        open.push(paymentId);
        throw err;
      }
    }
    toast.success('A dívida voltou ao saldo anterior.', { id });
  } catch (err) {
    toast.error(`${err instanceof DebtPaymentError ? err.message : 'Não foi possível desfazer tudo.'} Confira em «Ver pagamentos», em Dívidas.`, { id });
  }
}

/** Abate a dívida e conta o resultado, com Desfazer. A categoria já foi salva antes. Devolve null quando a dívida não mudou. */
export async function linkPaymentsAndNotify(uid: string, debt: Debt, payments: readonly LinkablePayment[]): Promise<DebtLinkReceipt | null> {
  // Nenhum serve: a tela já disse que a dívida não muda.
  if (payments.every(p => linkBlocker(debt, p) !== null)) return null;
  const { paymentIds, abatedCents, skipped, settled, error } = await linkPaymentsToDebt(uid, debt, payments);
  const left = skipped > 0 ? ` ${pagamentos(skipped)} ${skipped === 1 ? 'ficou' : 'ficaram'} de fora: já ${skipped === 1 ? 'pagava' : 'pagavam'} outra coisa ou não ${skipped === 1 ? 'abate' : 'abatem'} esta dívida.` : '';
  if (paymentIds.length === 0) {
    toast.error(`${debt.name} não mudou. ${error ?? left.trim()}`);
    return null;
  }
  const open = [...paymentIds];
  let running: Promise<void> | null = null;
  // Dois avisos podem oferecer o mesmo Desfazer: o segundo toque espera o primeiro.
  const undo = () => (running ??= undoAll(uid, open).finally(() => { running = null; }));
  const noticeId = toast(t => (
    <span className="flex items-center gap-3 text-sm">
      <span>
        {settled ? `${debt.name} quitada!` : `${pagamentos(paymentIds.length)} em ${debt.name}: ${formatBRL(abatedCents)} a menos no saldo.`}{left}
        {error && ` Parou no meio: ${error}`}
      </span>
      <button type="button" className="min-h-11 shrink-0 font-semibold text-quantum-accent" onClick={() => { toast.dismiss(t.id); void undo(); }}>Desfazer</button>
    </span>
  ), { duration: 10_000 });
  return { debtName: debt.name, isOpen: () => open.length > 0 && running === null, dismissNotice: () => toast.dismiss(noticeId), undo };
}
