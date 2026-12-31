import { useMemo, useState } from 'react';
import { toCentavos, type Centavos } from '../../shared/types/money';
import { useDebts } from '../../hooks/useDebts';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { RhnetPreview } from './readRhnetPayslip';
import { DebtPaymentError, registerPayrollInstallment } from '../debts/debtPayments';
import { bankLoanTerms, leftToPayCents, type BankLoanTerms } from '../debts/loanTerms';
import { todayLocalISO } from '../../shared/lib/txDate';
import {
  extractPayrollLoans, installmentPaidOn, isNewLoan, isRecentPayslip, loanAmortizationCents, loanCreditor, loanDebtName, planLoanSync, shiftMonth, type LoanPlan,
} from './payrollLoans';
import { moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

type LoanUpdate = Extract<LoanPlan, { kind: 'update' }>;
type NewLoan = Extract<LoanPlan, { kind: 'propose' | 'renewed' }>;

function competenceLabel(reference: string): string {
  const [year, month] = reference.split('-');
  return `${month ?? ''}/${year ?? ''}`;
}

/**
 * P15 · R10 (D3): consignados do contracheque em Dívidas.
 * Propõe criar com um toque (ou ligar a uma dívida já cadastrada), propõe atualizar parcelas pagas e
 * alerta quando um consignado some. Nada muda em Dívidas sem um toque da pessoa:
 * abrir o contracheque só mostra a proposta. Só encerra contrato quando a
 * pessoa confirma que outro o substituiu; nunca apaga dívida.
 */
export default function PayrollLoansSync({ uid, preview, format }: {
  uid: string; preview: Pick<RhnetPreview, 'reference' | 'items'>; format: (value: Centavos) => string;
}) {
  const { debts, loading, addDebt, updateDebt } = useDebts(uid);
  const loans = useMemo(() => extractPayrollLoans(preview.items), [preview.items]);
  const plan = useMemo(() => loading ? [] : planLoanSync(preview.reference, loans, debts), [loading, preview.reference, loans, debts]);
  const [updated, setUpdated] = useState<string[]>([]);
  const [applying, setApplying] = useState(false);
  const [updateError, setUpdateError] = useState(false);
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);
  const pendingUpdates = plan.filter((p): p is LoanUpdate => p.kind === 'update');

  /**
   * Com o histórico de pagamentos (Supabase): cada parcela nova vira um pagamento
   * de origem "contracheque", que abate do saldo a parte que amortiza e soma a parcela.
   * Sem ele: só avança as parcelas pagas, como antes.
   */
  async function applyOne(item: LoanUpdate): Promise<string> {
    const base = `${item.loan.description}: ${item.from} → ${item.loan.paid} de ${item.loan.total} parcelas pagas`;
    const debt = debts.find(d => d.id === item.debtId);
    if (!debt || !(debt.remainingCents > 0)) {
      await updateDebt(item.debtId, { paidInstallments: item.loan.paid });
      return base;
    }
    let remaining: number = debt.remainingCents;
    let paid = item.from;
    let applied = 0;
    while (paid < item.loan.paid && remaining > 0) {
      const amount = loanAmortizationCents({
        remainingCents: remaining, interestRate: debt.interestRate,
        installmentCents: item.loan.installmentCents, installmentsLeft: debt.installments - paid,
      });
      if (amount <= 0) break;
      const installment = paid + 1;
      // O banco confere a contagem: outra aba que já registrou esta parcela faz a chamada ser recusada.
      const result = await registerPayrollInstallment(uid, {
        debtId: item.debtId, amountCents: amount, expectedPaidInstallments: paid,
        paidOn: installmentPaidOn(preview.reference, item.loan.paid, installment),
        note: `Contracheque ${competenceLabel(preview.reference)} · parcela ${installment} de ${item.loan.total} de ${format(item.loan.installmentCents)}`,
      });
      applied += result.appliedCents;
      remaining = result.remainingCents;
      paid = installment;
      if (!result.active) break;
    }
    // Saldo zerado antes da última parcela do contracheque: a contagem fica na parcela registrada,
    // para que desfazer o pagamento no histórico devolva a dívida ao ponto de antes.
    if (paid < item.loan.paid && remaining <= 0) {
      return `${item.loan.description}: saldo quitado na parcela ${paid} de ${item.loan.total} · ${format(applied as Centavos)} abatidos do saldo`;
    }
    return `${base} · ${format(applied as Centavos)} abatidos do saldo`;
  }

  // D3 revisto (auditoria 17/12): parcelas pagas só avançam com o toque da pessoa.
  async function applyUpdates() {
    setApplying(true); setUpdateError(false); setAlreadyRegistered(false);
    for (const item of pendingUpdates) {
      try {
        const text = await applyOne(item);
        setUpdated(list => [...list, text]);
      } catch (error) {
        if (error instanceof DebtPaymentError && error.code === 'already_registered') { setAlreadyRegistered(true); continue; }
        logSanitizedFirebaseError('debt_update', error);
        setUpdateError(true);
      }
    }
    setApplying(false);
  }

  async function createLoan(item: NewLoan, terms: BankLoanTerms) {
    // Primeiro encerra o antigo: se a criação falhar, o contracheque volta a propor o novo.
    if (item.kind === 'renewed') await updateDebt(item.debtId, { active: false });
    await addDebt({
      name: loanDebtName(item.loan), creditor: loanCreditor(item.loan), ...terms,
      installments: item.loan.total, paidInstallments: item.loan.paid, dueDayOfMonth: 1, startDate: item.startDate,
      category: 'emprestimo', active: true,
    });
    setUpdated(list => [...list, `${item.loan.description}: cadastrado em Dívidas. A parcela já vem descontada do salário e não entra em Contas a pagar.`]);
  }

  async function linkLoan(item: NewLoan) {
    if (item.kind !== 'propose' || !item.similar) return;
    await updateDebt(item.similar.debtId, { name: loanDebtName({ ...item.loan, description: item.similar.name }), startDate: item.startDate });
    setUpdated(list => [...list, `${item.loan.description}: ligado à dívida que já existia.`]);
  }

  if (!loans.length && !plan.some(p => p.kind === 'missing') && !updated.length) return null;
  const recent = isRecentPayslip(preview.reference, todayLocalISO());
  const newLoans = plan.filter(isNewLoan);
  const proposals = recent ? newLoans : [];
  const finished = plan.filter((p): p is Extract<LoanPlan, { kind: 'finished' }> => p.kind === 'finished');
  const reviews = plan.filter((p): p is Extract<LoanPlan, { kind: 'review' }> => p.kind === 'review');
  const missing = plan.filter((p): p is Extract<LoanPlan, { kind: 'missing' }> => p.kind === 'missing');

  return <section className={`space-y-3 ${moduleCard} p-4`} aria-label="Consignados em Dívidas">
    <h3 className="font-semibold">Consignados em Dívidas</h3>
    {loading && <p className="text-quantum-fgMuted">Carregando dívidas…</p>}
    {alreadyRegistered && <p role="alert">Parte destas parcelas já tinha sido registrada, talvez em outra janela. Nada foi lançado em dobro; confira o saldo em Dívidas.</p>}
    {updated.length > 0 && <ul role="status" className="list-disc pl-5">{updated.map(text => <li key={text}>{text}</li>)}</ul>}
    {pendingUpdates.length > 0 && <div className="space-y-2" aria-label="Parcelas a atualizar">
      <ul className="list-disc pl-5">{pendingUpdates.map(item => <li key={item.debtId}>
        {item.loan.description}: {item.from} → {item.loan.paid} de {item.loan.total} parcelas pagas
      </li>)}</ul>
      <p className="text-quantum-fgMuted">Cada parcela abate do saldo devedor a parte que amortiza a dívida e entra no histórico de pagamentos.</p>
      {updateError && <p role="alert">Não foi possível atualizar todas as dívidas. Tente de novo.</p>}
      <button type="button" disabled={applying} onClick={() => void applyUpdates()} className={modulePrimaryButton}>
        {applying ? 'Atualizando…' : 'Atualizar parcelas em Dívidas'}
      </button>
    </div>}
    {reviews.map(r => <p key={r.loan.code} role="alert">
      {r.loan.description} (rubrica {r.loan.code}): {r.reason === 'rubric_repeated'
        ? 'há mais de uma ocorrência desta rubrica no contracheque'
        : r.reason === 'multiple_debts' ? 'há mais de uma dívida ativa com esta rubrica'
          : 'o prazo ou a data estimada de início não corresponde à dívida cadastrada'}.
      Confira o contrato em Dívidas antes de atualizar; nenhuma parcela desta rubrica foi alterada.
    </p>)}
    {missing.map(m => <p key={m.debtId} role="alert">
      {m.name} não aparece neste contracheque ({m.paid} de {m.total} parcelas pagas). Confira se foi quitado ou renegociado; a dívida não foi alterada.
    </p>)}
    {proposals.map(p => <LoanProposal key={p.loan.code} plan={p} format={format}
      onCreate={terms => createLoan(p, terms)} onLink={() => linkLoan(p)} />)}
    {!recent && newLoans.length > 0 && <p>{newLoans.length === 1 ? 'Há um empréstimo que não está' : `Há ${newLoans.length} empréstimos que não estão`} em Dívidas, mas este contracheque é antigo. Importe o mais recente para cadastrar com a contagem certa.</p>}
    {finished.map(f => <p key={f.loan.code}>{f.loan.description}: última parcela neste contracheque. Não há mais nada a cadastrar.</p>)}
    {!loading && !newLoans.length && !finished.length && !missing.length && !reviews.length && !updated.length && !pendingUpdates.length && <p className="text-quantum-fgMuted">Consignados deste contracheque já estão em Dívidas.</p>}
  </section>;
}

function LoanProposal({ plan, format, onCreate, onLink }: {
  plan: NewLoan; format: (value: Centavos) => string;
  onCreate: (terms: BankLoanTerms) => Promise<void>; onLink: () => Promise<void>;
}) {
  const { loan } = plan;
  const [balance, setBalance] = useState('');
  const [state, setState] = useState<'form' | 'saving' | 'skipped' | { error: string }>('form');
  const contract = { installmentCents: loan.installmentCents, installments: loan.total, paidInstallments: loan.paid };
  const left = loan.total - loan.paid;
  const similar = plan.kind === 'propose' ? plan.similar : undefined;
  const saving = state === 'saving';

  if (state === 'skipped') return null;

  async function run(action: () => Promise<void>, failure: string) {
    setState('saving');
    try {
      await action();
      setState('form');
    } catch (error) {
      logSanitizedFirebaseError('debt_add', error);
      setState({ error: failure });
    }
  }

  async function submit() {
    let balanceCents: Centavos | null = null;
    if (balance.trim()) {
      try { balanceCents = toCentavos(balance.trim()); } catch { setState({ error: 'Informe o saldo em reais (ex.: 12.345,67) ou deixe em branco.' }); return; }
    }
    const terms = bankLoanTerms({ ...contract, balanceCents });
    if (!terms) {
      setState({ error: `Esse saldo não combina com ${left} ${left === 1 ? 'parcela' : 'parcelas'} de ${format(loan.installmentCents)}. Confira no banco ou deixe em branco.` });
      return;
    }
    await run(() => onCreate(terms), 'Não foi possível cadastrar o empréstimo. Tente de novo.');
  }

  return <form className="space-y-3 rounded-lg border border-quantum-border p-3" onSubmit={e => { e.preventDefault(); void submit(); }}
    aria-label={`Cadastrar empréstimo ${loan.description}`}>
    <div>
      <p className="text-quantum-fgMuted">{plan.kind === 'renewed' ? 'Contrato novo na mesma rubrica' : 'Empréstimo novo no contracheque'}</p>
      <p className="break-words font-semibold">{loan.description}</p>
    </div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
      {([
        ['Parcela', format(loan.installmentCents)],
        ['Pagas', `${loan.paid} de ${loan.total}`],
        ['Ainda será descontado', format(leftToPayCents(contract))],
        ['Última parcela', competenceLabel(shiftMonth(plan.startDate.slice(0, 7), loan.total - 1).slice(0, 7))],
      ] as const).map(([label, value]) => <div key={label}>
        <dt className="text-xs text-quantum-fgMuted">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd>
      </div>)}
    </dl>
    {plan.kind === 'renewed' && <p>O contrato cadastrado ({plan.paid} de {plan.total} parcelas pagas) começou antes deste. Ao cadastrar o novo, o antigo é encerrado e continua no seu histórico.</p>}
    {similar && <p>Você já tem «{similar.name}» em Dívidas, com o mesmo número de parcelas. Se for este empréstimo, ligue os dois para não contar duas vezes.</p>}
    <details>
      <summary className="cursor-pointer py-2">Tenho o saldo para quitar no banco (opcional)</summary>
      <label className="flex max-w-xs flex-col gap-1 text-xs">Saldo devedor (R$)
        <input inputMode="decimal" value={balance} onChange={e => setBalance(e.target.value)}
          className="rounded-lg border border-quantum-border bg-transparent px-2 py-2 text-base" />
      </label>
      <p className="mt-1 text-xs text-quantum-fgMuted">Com ele, o app calcula os juros do contrato. Sem ele, vale a soma das parcelas que faltam.</p>
    </details>
    {typeof state === 'object' && <p role="alert">{state.error}</p>}
    <div className="flex flex-wrap gap-2">
      {similar && <button type="button" disabled={saving} className={modulePrimaryButton}
        onClick={() => void run(onLink, 'Não foi possível ligar o empréstimo. Tente de novo.')}>É o mesmo, ligar</button>}
      <button type="submit" disabled={saving} className={similar ? moduleSecondaryButton : modulePrimaryButton}>
        {saving ? 'Salvando…' : plan.kind === 'renewed' ? 'Encerrar o antigo e cadastrar o novo' : similar ? 'É outro, cadastrar' : 'Cadastrar em Dívidas'}
      </button>
      <button type="button" disabled={saving} onClick={() => setState('skipped')} className={moduleSecondaryButton}>Agora não</button>
    </div>
  </form>;
}
