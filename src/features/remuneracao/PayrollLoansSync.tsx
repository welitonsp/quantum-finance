import { useMemo, useState } from 'react';
import Decimal from 'decimal.js';
import { toCentavos, multiplyCentavos, type Centavos } from '../../shared/types/money';
import { useDebts } from '../../hooks/useDebts';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { RhnetPreview } from './readRhnetPayslip';
import { DebtPaymentError, debtPaymentsEnabled, registerPayrollInstallment } from '../debts/debtPayments';
import {
  extractPayrollLoans, installmentPaidOn, loanAmortizationCents, loanDebtName, planLoanSync, type LoanPlan, type PayrollLoan,
} from './payrollLoans';
import { moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

type LoanUpdate = Extract<LoanPlan, { kind: 'update' }>;

function competenceLabel(reference: string): string {
  const [year, month] = reference.split('-');
  return `${month ?? ''}/${year ?? ''}`;
}

/**
 * P15 · R10 (D3): consignados do contracheque em Dívidas.
 * Propõe criar (saldo devedor pedido à pessoa), propõe atualizar parcelas pagas e
 * alerta quando um consignado some. Nada muda em Dívidas sem um toque da pessoa:
 * abrir o contracheque só mostra a proposta. Nunca dá baixa nem apaga dívida.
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

  const historyEnabled = debtPaymentsEnabled();

  /**
   * Com o histórico de pagamentos (Supabase): cada parcela nova vira um pagamento
   * de origem "contracheque", que abate do saldo a parte que amortiza e soma a parcela.
   * Sem ele: só avança as parcelas pagas, como antes.
   */
  async function applyOne(item: LoanUpdate): Promise<string> {
    const base = `${item.loan.description}: ${item.from} → ${item.loan.paid} de ${item.loan.total} parcelas pagas`;
    const debt = debts.find(d => d.id === item.debtId);
    if (!historyEnabled || !debt || !(debt.remainingCents > 0)) {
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

  if (!loans.length && !plan.some(p => p.kind === 'missing')) return null;
  const proposals = plan.filter((p): p is Extract<LoanPlan, { kind: 'propose' }> => p.kind === 'propose');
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
      {historyEnabled && <p className="text-quantum-fgMuted">Cada parcela abate do saldo devedor a parte que amortiza a dívida e entra no histórico de pagamentos.</p>}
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
    {proposals.map(p => <LoanProposal key={p.loan.code} loan={p.loan} startDate={p.startDate} format={format}
      onCreate={data => addDebt(data).then(() => undefined)} />)}
    {!loading && !proposals.length && !missing.length && !reviews.length && !updated.length && !pendingUpdates.length && <p className="text-quantum-fgMuted">Consignados deste contracheque já estão em Dívidas.</p>}
  </section>;
}

function LoanProposal({ loan, startDate, format, onCreate }: {
  loan: PayrollLoan; startDate: string; format: (value: Centavos) => string;
  onCreate: (data: Parameters<ReturnType<typeof useDebts>['addDebt']>[0]) => Promise<void>;
}) {
  const [remaining, setRemaining] = useState('');
  const [rate, setRate] = useState('');
  const [state, setState] = useState<'form' | 'saving' | 'done' | 'skipped' | { error: string }>('form');
  const totalCents = multiplyCentavos(loan.installmentCents, loan.total);

  if (state === 'done') return <p role="status">{loan.description} criado em Dívidas.</p>;
  if (state === 'skipped') return null;

  async function submit() {
    let remainingCents: Centavos; let interestRate = 0;
    try {
      remainingCents = toCentavos(remaining.trim());
      if (rate.trim()) interestRate = new Decimal(rate.trim().replace(',', '.')).div(100).toNumber();
    } catch { setState({ error: 'Informe o saldo devedor em reais (ex.: 12.345,67).' }); return; }
    if (remainingCents <= 0 || remainingCents > totalCents) { setState({ error: `O saldo devedor precisa ser maior que zero e até ${format(totalCents)}.` }); return; }
    if (!(interestRate >= 0 && interestRate < 1)) { setState({ error: 'Taxa de juros inválida.' }); return; }
    setState('saving');
    try {
      await onCreate({
        name: loanDebtName(loan), creditor: '', totalCents, remainingCents, interestRate,
        installments: loan.total, paidInstallments: loan.paid, dueDayOfMonth: 1, startDate,
        category: 'emprestimo', active: true,
      });
      setState('done');
    } catch (error) {
      logSanitizedFirebaseError('debt_add', error);
      setState({ error: 'Não foi possível criar a dívida. Tente de novo.' });
    }
  }

  return <form className="space-y-2 rounded-lg border border-quantum-border p-3" onSubmit={e => { e.preventDefault(); void submit(); }}
    aria-label={`Criar dívida ${loan.description}`}>
    <p><strong>{loan.description}</strong> · parcela {format(loan.installmentCents)} · {loan.paid} de {loan.total} pagas</p>
    <p className="text-quantum-fgMuted">Novo consignado. Criar em Dívidas? O contracheque não traz o saldo devedor: informe o do extrato do banco.</p>
    <div className="flex flex-wrap gap-2">
      <label className="flex flex-col text-xs">Saldo devedor (R$)
        <input inputMode="decimal" value={remaining} onChange={e => setRemaining(e.target.value)} required
          className="rounded-lg border border-quantum-border px-2 py-2 text-base" />
      </label>
      <label className="flex flex-col text-xs">Juros % ao mês (opcional)
        <input inputMode="decimal" value={rate} onChange={e => setRate(e.target.value)}
          className="rounded-lg border border-quantum-border px-2 py-2 text-base" />
      </label>
    </div>
    {typeof state === 'object' && <p role="alert">{state.error}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" disabled={state === 'saving'} className={modulePrimaryButton}>
        {state === 'saving' ? 'Criando…' : 'Criar dívida'}
      </button>
      <button type="button" onClick={() => setState('skipped')} className={moduleSecondaryButton}>Agora não</button>
    </div>
  </form>;
}
