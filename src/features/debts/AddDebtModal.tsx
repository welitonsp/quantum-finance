import { useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import toast from 'react-hot-toast';

import type { DebtCategory, DebtCreateDTO } from '../../hooks/useDebts';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import { formatPercent } from '../../utils/formatters';
import { CATEGORY_LABELS, CATEGORY_OPTIONS } from './debtCategories';
import { DebtDialog, DebtField, DebtSelect, DialogActions } from './DebtDialog';
import {
  bankPlan, debtFromForm, emptyDebtForm, fixedPlan, isPayrollForm, MAX_TEXT, validateDebtForm,
  type BankPlan, type DebtForm, type DebtFormErrors, type DebtShape, type FixedPlan,
} from './debtForm';

const SHAPE_OPTIONS: readonly (readonly [DebtShape, string])[] = [
  ['banco', 'Banco: sei o valor da parcela'],
  ['price', 'Igual todo mês (total e juros)'],
  ['fixo', 'Valor combinado, sem juros (família, amigos)'],
  ['sac', 'Diminui todo mês (SAC, comum em imóveis)'],
];

/** Campos digitados como texto. */
type TextKey = { [K in keyof DebtForm]: string extends DebtForm[K] ? K : never }[keyof DebtForm];
type FieldRenderer = (key: TextKey, label: string, placeholder: string, input?: InputHTMLAttributes<HTMLInputElement>) => ReactNode;

const MONEY = { inputMode: 'decimal' } as const;
const NUMBER = { type: 'number' } as const;

/** Cadastro de dívida. As regras e os valores gravados saem só de debtForm. */
export function AddDebtModal({ onClose, onSave }: {
  onClose: () => void;
  onSave: (data: DebtCreateDTO) => Promise<void>;
}) {
  const [form, setForm] = useState(() => emptyDebtForm(todayLocalISO()));
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<DebtFormErrors>({});
  const set = (patch: Partial<DebtForm>) => setForm(current => ({ ...current, ...patch }));
  const payroll = isPayrollForm(form);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const found = validateDebtForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      await onSave(debtFromForm(form));
      toast.success('Dívida adicionada com sucesso.');
      onClose();
    } catch (err) {
      logSanitizedFirebaseError('debt_add', err);
      toast.error('Erro ao salvar dívida. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const field: FieldRenderer = (key, label, placeholder, input) => (
    <DebtField {...input} id={`debt-${key}`} label={label} placeholder={placeholder} value={form[key]} error={errors[key]}
      onChange={e => set({ [key]: e.target.value })} />
  );

  return (
    <DebtDialog label="Adicionar dívida" size="medium" busy={saving} onClose={onClose}>
      <h2 className="text-lg font-semibold">Nova Dívida</h2>
      <form onSubmit={e => { void handleSubmit(e); }} noValidate className="space-y-4">
        {field('name', 'Nome da dívida', 'Ex: Empréstimo pessoal Caixa', { maxLength: MAX_TEXT })}
        {field('creditor', 'Credor', 'Ex: Banco Caixa', { maxLength: MAX_TEXT })}
        <DebtSelect id="debt-shape" label="Como é a parcela" value={form.shape} onChange={e => set({ shape: e.target.value as DebtShape })}>
          {SHAPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </DebtSelect>

        {form.shape === 'banco' && <BankFields form={form} set={set} field={field} />}
        {form.shape === 'fixo' && <FixedFields form={form} field={field} />}
        {(form.shape === 'price' || form.shape === 'sac') && <ContractFields sac={form.shape === 'sac'} field={field} />}

        {!payroll && field('dueDay', 'Dia do vencimento', '10', NUMBER)}
        {field('startDate', 'Data de início', '', { type: 'date' })}
        {form.shape === 'banco' && <Hint>O mês da primeira parcela, mesmo que já tenha passado.</Hint>}
        {!payroll && (
          <DebtSelect id="debt-category" label="Categoria" value={form.category} onChange={e => set({ category: e.target.value as DebtCategory })}>
            {CATEGORY_OPTIONS.map(c => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
          </DebtSelect>
        )}
        <DialogActions onCancel={onClose} submitLabel="Salvar" saving={saving} />
      </form>
    </DebtDialog>
  );
}

function Hint({ children, role }: { children: ReactNode; role?: 'status' }) {
  return <p role={role} className="text-xs text-quantum-fgMuted">{children}</p>;
}

function BankFields({ form, set, field }: { form: DebtForm; set: (patch: Partial<DebtForm>) => void; field: FieldRenderer }) {
  const plan = bankPlan(form);
  return <>
    {field('installment', 'Valor da parcela (R$)', '0,00', MONEY)}
    {field('installments', 'Nº de parcelas', '48', NUMBER)}
    {field('paidInstallments', 'Parcelas já pagas', '0', NUMBER)}
    {field('bankBalance', 'Saldo para quitar no banco (R$, opcional)', '0,00', MONEY)}
    {plan && <Hint role="status">{bankPlanText(plan)}</Hint>}
    <label className="flex min-h-11 items-center gap-2 text-sm text-quantum-fg">
      <input type="checkbox" checked={form.payroll} onChange={e => set({ payroll: e.target.checked })} />
      Vem descontado no contracheque
    </label>
    {form.payroll && <>
      {field('rubric', 'Código do desconto no contracheque', '6 números', { inputMode: 'numeric' })}
      <Hint>A parcela não entra em Contas a pagar, porque sai antes de o salário cair na conta. Ao importar o contracheque, um toque atualiza as parcelas.</Hint>
    </>}
  </>;
}

function FixedFields({ form, field }: { form: DebtForm; field: FieldRenderer }) {
  const plan = fixedPlan(form);
  return <>
    {field('total', 'Valor total (R$)', '0,00', MONEY)}
    {field('paid', 'Valor já pago (R$)', '0,00', MONEY)}
    {field('fixedPayment', 'Valor combinado por mês (R$)', '0,00', MONEY)}
    {plan && <Hint>{fixedPlanText(plan)} Se pagar a mais num mês, termina antes.</Hint>}
    {field('paidInstallments', 'Parcelas já pagas', '0', NUMBER)}
  </>;
}

function ContractFields({ sac, field }: { sac: boolean; field: FieldRenderer }) {
  return <>
    {field('total', 'Valor total (R$)', '0,00', MONEY)}
    {sac ? field('balance', 'Saldo devedor hoje (R$)', '0,00', MONEY) : field('paid', 'Valor já pago (R$)', '0,00', MONEY)}
    {field('interestRate', 'Taxa de juros a.m. (%)', '1,85')}
    {sac && <Hint>Se o contrato mostra a taxa ao ano, divida por 12: 6% ao ano vira 0,5.</Hint>}
    {field('fee', 'Seguro e taxas por mês (R$)', '0,00', MONEY)}
    {field('installments', 'Nº de parcelas', '12', NUMBER)}
    {field('paidInstallments', 'Parcelas já pagas', '0', NUMBER)}
  </>;
}

function bankPlanText({ left, leftToPayCents, interestRate }: BankPlan): string {
  return `${left === 1 ? 'Falta 1 parcela' : `Faltam ${left} parcelas`}, ${formatBRL(leftToPayCents)} a pagar.${interestRate > 0
    ? ` Juros calculados pelo saldo: ${formatPercent(interestRate * 100, 2)} ao mês.`
    : ' Os juros já estão dentro das parcelas.'}`;
}

function fixedPlanText({ left, paymentCents, lastCents }: FixedPlan): string {
  if (left === 1) return `Falta 1 parcela de ${formatBRL(lastCents)}.`;
  if (lastCents === paymentCents) return `Faltam ${left} parcelas de ${formatBRL(paymentCents)}.`;
  return `Faltam ${left} parcelas: ${left - 1} de ${formatBRL(paymentCents)} e a última de ${formatBRL(lastCents)}.`;
}
