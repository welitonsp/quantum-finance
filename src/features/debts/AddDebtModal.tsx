import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

import type { DebtAmortization, DebtCategory, DebtCreateDTO } from '../../hooks/useDebts';
import { fixedInstallmentsLeft } from '../../lib/debtMath';
import { formatBRL, toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { loanDebtName } from '../remuneracao/payrollLoans';
import { todayLocalISO } from '../../shared/lib/txDate';

import { formatPercent } from '../../utils/formatters';
import { bankLoanTerms, leftToPayCents } from './loanTerms';
import { CATEGORY_LABELS, CATEGORY_OPTIONS } from './debtCategories';

interface AddDebtModalProps {
  onClose: () => void;
  onSave:  (data: DebtCreateDTO) => Promise<void>;
}

/** Limites do banco: nome/credor até 80 caracteres; taxa (fração) < 1 com 6 casas. */
const MAX_TEXT = 80;
const MAX_RATE_PERCENT = 99.9999;

type Shape = DebtAmortization | 'fixo' | 'banco';

const EMPTY_FORM = {
  name:             '',
  creditor:         '',
  totalCents:       '',   // user types BRL value; we convert
  paidCents:        '',   // já pago (opcional)
  paidInstallments: '',   // parcelas já pagas (opcional)
  interestRate:     '',   // percent, e.g. "1.85"
  installments:     '',
  dueDayOfMonth:    '',
  category:         'emprestimo' as DebtCategory,
  amortization:     'banco' as Shape,
  installmentCents: '',   // valor da parcela, como está no contrato ou no contracheque
  bankBalance:      '',   // saldo para quitar no banco (opcional)
  payroll:          false,
  rubric:           '',   // código do desconto no contracheque
  fixedCents:       '',   // valor combinado por mês, sem juros
  balanceCents:     '',   // saldo devedor de hoje (SAC)
  feeCents:         '',   // seguro e taxas por mês (opcional)
};

/** Saldo, parcelas que faltam e valor da última. Nulo enquanto falta algum valor. */
function fixedPlan(form: Pick<typeof EMPTY_FORM, 'totalCents' | 'paidCents' | 'fixedCents'>) {
  try {
    const balance = toCentavos(form.totalCents) - (form.paidCents.trim() === '' ? 0 : toCentavos(form.paidCents));
    const payment = toCentavos(form.fixedCents);
    if (balance <= 0 || payment <= 0) return null;
    const left = fixedInstallmentsLeft(balance, payment);
    return { payment, left, last: (balance - payment * (left - 1)) as Centavos };
  } catch {
    return null;
  }
}

/** Empréstimo de banco: o que a pessoa sabe é a parcela, quantas são e quantas pagou. */
function bankPlan(form: typeof EMPTY_FORM) {
  try {
    const installmentCents = toCentavos(form.installmentCents);
    const installments = Number(form.installments); const paidInstallments = Number(form.paidInstallments.trim() || 0);
    if (installmentCents <= 0 || !Number.isInteger(installments) || !Number.isInteger(paidInstallments)
      || paidInstallments < 0 || installments > 600 || paidInstallments >= installments) return null;
    const contract = { installmentCents, installments, paidInstallments };
    const terms = bankLoanTerms({ ...contract, balanceCents: form.bankBalance.trim() ? toCentavos(form.bankBalance) : null });
    return terms && { ...terms, leftToPay: leftToPayCents(contract), left: installments - paidInstallments };
  } catch {
    return null;
  }
}

export function AddDebtModal({ onClose, onSave }: AddDebtModalProps) {
  const [form,     setForm]     = useState(() => ({ ...EMPTY_FORM, startDate: todayLocalISO() }));
  const [saving,   setSaving]   = useState(false);
  const [errors,   setErrors]   = useState<Record<string, string>>({});

  // No SAC o saldo tem correção: total menos o já pago não dá o saldo do contrato.
  const sac = form.amortization === 'sac';
  // Combinado entre pessoas: valor redondo por mês, sem juros, até acabar.
  const fixed = form.amortization === 'fixo';
  const plan = fixed ? fixedPlan(form) : null;

  const bank = form.amortization === 'banco';
  const loan = bank ? bankPlan(form) : null;
  const payroll = bank && form.payroll;

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!form.name.trim())          errs['name']          = 'Nome obrigatório';
    else if (form.name.trim().length > MAX_TEXT) errs['name'] = `Nome com até ${MAX_TEXT} caracteres`;
    if (!form.creditor.trim())      errs['creditor']      = 'Credor obrigatório';
    else if (form.creditor.trim().length > MAX_TEXT) errs['creditor'] = `Credor com até ${MAX_TEXT} caracteres`;
    if (!bank) {
      try {
        const cents = toCentavos(form.totalCents);
        if (cents <= 0) errs['totalCents'] = 'Valor deve ser positivo';
      } catch {
        errs['totalCents'] = 'Valor inválido';
      }
    } else {
      try {
        if (toCentavos(form.installmentCents) <= 0) errs['installmentCents'] = 'Informe o valor da parcela';
      } catch {
        errs['installmentCents'] = 'Informe o valor da parcela';
      }
      if (payroll && !/^\d{6}$/.test(form.rubric.trim())) errs['rubric'] = 'O código tem 6 números';
    }
    // Lote B: valor já pago e parcelas já pagas (opcionais; em branco = 0).
    if (sac && !errs['totalCents']) {
      try {
        const balance = toCentavos(form.balanceCents);
        if (balance <= 0) errs['balanceCents'] = 'Informe o saldo devedor de hoje';
        else if (balance > toCentavos(form.totalCents)) errs['balanceCents'] = 'O saldo não pode passar do valor total';
      } catch {
        errs['balanceCents'] = 'Informe o saldo devedor de hoje';
      }
    }
    if (!fixed && !bank && form.feeCents.trim() !== '') {
      try {
        if (toCentavos(form.feeCents) < 0) errs['feeCents'] = 'Valor não pode ser negativo';
      } catch {
        errs['feeCents'] = 'Valor inválido';
      }
    }
    if (!sac && !bank && form.paidCents.trim() !== '' && !errs['totalCents']) {
      try {
        const paid = toCentavos(form.paidCents);
        if (paid < 0) errs['paidCents'] = 'Valor não pode ser negativo';
        else if (paid >= toCentavos(form.totalCents)) errs['paidCents'] = 'O já pago deve ser menor que o valor total';
      } catch {
        errs['paidCents'] = 'Valor inválido';
      }
    }
    const rateText = fixed || bank ? '0' : form.interestRate.trim();
    const rate = Number(rateText.replace(',', '.'));
    // Taxa mensal em %: o banco guarda a fração (< 1) com 6 casas. Acima de 99,9999%
    // o arredondamento chega a 1,000000 e o banco recusa, então esse é o teto.
    // Em branco não vira 0% sozinho: uma dívida sem juros precisa ser dita (0).
    if (rateText === '') errs['interestRate'] = 'Informe a taxa (use 0 se não houver juros)';
    else if (isNaN(rate) || rate < 0 || rate > MAX_RATE_PERCENT) errs['interestRate'] = 'Taxa entre 0 e 99,99% ao mês';
    const paidInstText = form.paidInstallments.trim();
    const inst = fixed ? (plan ? plan.left + Number(paidInstText || 0) : 0) : parseInt(form.installments);
    if (fixed) {
      try {
        if (toCentavos(form.fixedCents) <= 0) errs['fixedCents'] = 'Informe o valor combinado por mês';
        else if (inst > 600) errs['fixedCents'] = 'Com esse valor passariam de 600 parcelas';
      } catch {
        errs['fixedCents'] = 'Informe o valor combinado por mês';
      }
    } else if (!inst || inst <= 0 || inst > 600) errs['installments'] = 'Número de parcelas entre 1 e 600';
    if (paidInstText !== '') {
      const paidInst = Number(paidInstText);
      if (!Number.isInteger(paidInst) || paidInst < 0) errs['paidInstallments'] = 'Número inválido';
      else if (inst > 0 && paidInst >= inst) errs['paidInstallments'] = 'Deve ser menor que o nº de parcelas';
    }
    if (bank && !loan && !errs['installmentCents'] && !errs['installments'] && !errs['paidInstallments']) {
      errs['bankBalance'] = 'Esse saldo não combina com as parcelas que faltam. Confira ou deixe em branco';
    }
    const day = parseInt(form.dueDayOfMonth);
    if (payroll) { /* sai no pagamento do salário */ } else if (!day || day < 1 || day > 31) errs['dueDayOfMonth'] = 'Dia inválido (1-31)';
    if (!form.startDate)            errs['startDate']     = 'Data de início obrigatória';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    try {
      const totalCents = loan ? loan.totalCents : toCentavos(form.totalCents);
      const paidCents = bank || form.paidCents.trim() === '' ? 0 : toCentavos(form.paidCents);

      await onSave({
        name:             payroll ? loanDebtName({ code: form.rubric.trim(), description: form.name.trim() }) : form.name.trim(),
        creditor:         form.creditor.trim(),
        totalCents,
        remainingCents:   loan ? loan.remainingCents : sac ? toCentavos(form.balanceCents) : (totalCents - paidCents) as Centavos,   // total menos o já pago
        interestRate:     loan ? loan.interestRate : fixed ? 0 : Number(form.interestRate.replace(',', '.')) / 100, // percent → rate
        installments:     plan ? plan.left + Number(form.paidInstallments.trim() || 0) : parseInt(form.installments),
        paidInstallments: form.paidInstallments.trim() === '' ? 0 : Number(form.paidInstallments),
        dueDayOfMonth:    payroll ? 1 : parseInt(form.dueDayOfMonth),
        startDate:        form.startDate,
        category:         payroll ? 'emprestimo' : form.category,
        active:           true,
        amortization:     sac ? 'sac' : 'price',
        ...(plan ? { fixedPaymentCents: plan.payment } : {}),
        monthlyFeeCents:  fixed || bank || form.feeCents.trim() === '' ? 0 as Centavos : toCentavos(form.feeCents),
      });
      toast.success('Dívida adicionada com sucesso.');
      onClose();
    } catch (err) {
      logSanitizedFirebaseError('debt_add', err);
      toast.error('Erro ao salvar dívida. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const field = (id: string, label: string, placeholder: string, type = 'text') => (
    <div>
      <label htmlFor={id} className="block text-xs font-semibold text-quantum-fgMuted mb-1">{label}</label>
      <input
        id={id}
        type={type}
        placeholder={placeholder}
        inputMode={type === 'text' && placeholder === '0,00' ? 'decimal' : undefined}
        value={form[id as keyof typeof form] as string}
        maxLength={id === 'name' || id === 'creditor' ? MAX_TEXT : undefined}
        onChange={e => setForm(f => ({ ...f, [id]: e.target.value }))}
        className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50"
      />
      {errors[id] && <p className="text-xs text-red-400 mt-1">{errors[id]}</p>}
    </div>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adicionar dívida"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4 animate-in fade-in duration-200"
    >
      <div className="bg-quantum-card w-full max-w-lg rounded-3xl p-6 shadow-2xl border border-quantum-border overflow-y-auto max-h-[90vh]">
        <h2 className="text-lg font-semibold text-quantum-fg mb-5">Nova Dívida</h2>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {field('name',          'Nome da dívida',      'Ex: Empréstimo pessoal Caixa')}
          {field('creditor',      'Credor',              'Ex: Banco Caixa')}
          <div>
            <label htmlFor="amortization" className="block text-xs font-semibold text-quantum-fgMuted mb-1">Como é a parcela</label>
            <select
              id="amortization"
              value={form.amortization}
              onChange={e => setForm(f => ({ ...f, amortization: e.target.value as Shape }))}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/50"
            >
              <option value="banco">Banco: sei o valor da parcela</option>
              <option value="price">Igual todo mês (total e juros)</option>
              <option value="fixo">Valor combinado, sem juros (família, amigos)</option>
              <option value="sac">Diminui todo mês (SAC, comum em imóveis)</option>
            </select>
          </div>
          {bank && <>
            {field('installmentCents', 'Valor da parcela (R$)', '0,00')}
            {field('installments', 'Nº de parcelas', '48', 'number')}
            {field('paidInstallments', 'Parcelas já pagas', '0', 'number')}
            {field('bankBalance', 'Saldo para quitar no banco (R$, opcional)', '0,00')}
            {loan && (
              <p role="status" className="text-xs text-quantum-fgMuted">
                {loan.left === 1 ? 'Falta 1 parcela' : `Faltam ${loan.left} parcelas`}, {formatBRL(loan.leftToPay)} a pagar.
                {loan.interestRate > 0
                  ? ` Juros calculados pelo saldo: ${formatPercent(loan.interestRate * 100, 2)} ao mês.`
                  : ' Os juros já estão dentro das parcelas.'}
              </p>
            )}
            <label className="flex min-h-11 items-center gap-2 text-sm text-quantum-fg">
              <input type="checkbox" checked={form.payroll} onChange={e => setForm(f => ({ ...f, payroll: e.target.checked }))} />
              Vem descontado no contracheque
            </label>
            {payroll && field('rubric', 'Código do desconto no contracheque', '6 números')}
            {payroll && <p className="text-xs text-quantum-fgMuted">A parcela não entra em Contas a pagar, porque sai antes de o salário cair na conta. Ao importar o contracheque, um toque atualiza as parcelas.</p>}
          </>}
          {!bank && field('totalCents', 'Valor total (R$)', '0,00')}
          {bank ? null : sac
            ? field('balanceCents', 'Saldo devedor hoje (R$)', '0,00')
            : field('paidCents',    'Valor já pago (R$)',   '0,00')}
          {bank ? null : fixed ? field('fixedCents', 'Valor combinado por mês (R$)', '0,00') : field('interestRate', 'Taxa de juros a.m. (%)', '1.85')}
          {plan && (
            <p className="text-xs text-quantum-fgMuted">
              {plan.left === 1 ? `Falta 1 parcela de ${formatBRL(plan.last)}.`
                : plan.last === plan.payment ? `Faltam ${plan.left} parcelas de ${formatBRL(plan.payment)}.`
                  : `Faltam ${plan.left} parcelas: ${plan.left - 1} de ${formatBRL(plan.payment)} e a última de ${formatBRL(plan.last)}.`}
              {' '}Se pagar a mais num mês, termina antes.
            </p>
          )}
          {sac && <p className="text-xs text-quantum-fgMuted">Se o contrato mostra a taxa ao ano, divida por 12: 6% ao ano vira 0,5.</p>}
          {!fixed && !bank && field('feeCents', 'Seguro e taxas por mês (R$)', '0,00')}
          {!fixed && !bank && field('installments', 'Nº de parcelas', '12', 'number')}
          {!bank && field('paidInstallments', 'Parcelas já pagas', '0', 'number')}
          {!payroll && field('dueDayOfMonth', 'Dia do vencimento',   '10', 'number')}
          {field('startDate',     'Data de início', '', 'date')}
          {bank && <p className="text-xs text-quantum-fgMuted">O mês da primeira parcela, mesmo que já tenha passado.</p>}

          {!payroll && <div>
            <label htmlFor="category" className="block text-xs font-semibold text-quantum-fgMuted mb-1">Categoria</label>
            <select
              id="category"
              value={form.category}
              onChange={e => setForm(f => ({ ...f, category: e.target.value as DebtCategory }))}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/50"
            >
              {CATEGORY_OPTIONS.map(c => (
                <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
              ))}
            </select>
          </div>}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl font-semibold text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl font-semibold bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Salvar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
