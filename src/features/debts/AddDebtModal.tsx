import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';

import { type DebtAmortization, type DebtCategory, type DebtCreateDTO } from '../../hooks/useDebts';
import { toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';

import { CATEGORY_LABELS, CATEGORY_OPTIONS } from './debtCategories';

interface AddDebtModalProps {
  onClose: () => void;
  onSave:  (data: DebtCreateDTO) => Promise<void>;
}

/** Limites do banco: nome/credor até 80 caracteres; taxa (fração) < 1 com 6 casas. */
const MAX_TEXT = 80;
const MAX_RATE_PERCENT = 99.9999;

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
  amortization:     'price' as DebtAmortization,
  balanceCents:     '',   // saldo devedor de hoje (SAC)
  feeCents:         '',   // seguro e taxas por mês (opcional)
};

export function AddDebtModal({ onClose, onSave }: AddDebtModalProps) {
  const [form,     setForm]     = useState(() => ({ ...EMPTY_FORM, startDate: todayLocalISO() }));
  const [saving,   setSaving]   = useState(false);
  const [errors,   setErrors]   = useState<Record<string, string>>({});

  // No SAC o saldo tem correção: total menos o já pago não dá o saldo do contrato.
  const sac = form.amortization === 'sac';

  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!form.name.trim())          errs['name']          = 'Nome obrigatório';
    else if (form.name.trim().length > MAX_TEXT) errs['name'] = `Nome com até ${MAX_TEXT} caracteres`;
    if (!form.creditor.trim())      errs['creditor']      = 'Credor obrigatório';
    else if (form.creditor.trim().length > MAX_TEXT) errs['creditor'] = `Credor com até ${MAX_TEXT} caracteres`;
    try {
      const cents = toCentavos(form.totalCents);
      if (cents <= 0) errs['totalCents'] = 'Valor deve ser positivo';
    } catch {
      errs['totalCents'] = 'Valor inválido';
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
    if (form.feeCents.trim() !== '') {
      try {
        if (toCentavos(form.feeCents) < 0) errs['feeCents'] = 'Valor não pode ser negativo';
      } catch {
        errs['feeCents'] = 'Valor inválido';
      }
    }
    if (!sac && form.paidCents.trim() !== '' && !errs['totalCents']) {
      try {
        const paid = toCentavos(form.paidCents);
        if (paid < 0) errs['paidCents'] = 'Valor não pode ser negativo';
        else if (paid >= toCentavos(form.totalCents)) errs['paidCents'] = 'O já pago deve ser menor que o valor total';
      } catch {
        errs['paidCents'] = 'Valor inválido';
      }
    }
    const rateText = form.interestRate.trim();
    const rate = Number(rateText.replace(',', '.'));
    // Taxa mensal em %: o banco guarda a fração (< 1) com 6 casas. Acima de 99,9999%
    // o arredondamento chega a 1,000000 e o banco recusa, então esse é o teto.
    // Em branco não vira 0% sozinho: uma dívida sem juros precisa ser dita (0).
    if (rateText === '') errs['interestRate'] = 'Informe a taxa (use 0 se não houver juros)';
    else if (isNaN(rate) || rate < 0 || rate > MAX_RATE_PERCENT) errs['interestRate'] = 'Taxa entre 0 e 99,99% ao mês';
    const inst = parseInt(form.installments);
    if (!inst || inst <= 0 || inst > 600) errs['installments'] = 'Número de parcelas entre 1 e 600';
    const paidInstText = form.paidInstallments.trim();
    if (paidInstText !== '') {
      const paidInst = Number(paidInstText);
      if (!Number.isInteger(paidInst) || paidInst < 0) errs['paidInstallments'] = 'Número inválido';
      else if (inst > 0 && paidInst >= inst) errs['paidInstallments'] = 'Deve ser menor que o nº de parcelas';
    }
    const day = parseInt(form.dueDayOfMonth);
    if (!day || day < 1 || day > 31) errs['dueDayOfMonth'] = 'Dia inválido (1-31)';
    if (!form.startDate)            errs['startDate']     = 'Data de início obrigatória';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setSaving(true);
    try {
      const totalCents = toCentavos(form.totalCents);
      const paidCents = form.paidCents.trim() === '' ? 0 : toCentavos(form.paidCents);

      await onSave({
        name:             form.name.trim(),
        creditor:         form.creditor.trim(),
        totalCents,
        remainingCents:   sac ? toCentavos(form.balanceCents) : (totalCents - paidCents) as Centavos,   // total menos o já pago
        interestRate:     Number(form.interestRate.replace(',', '.')) / 100, // percent → rate
        installments:     parseInt(form.installments),
        paidInstallments: form.paidInstallments.trim() === '' ? 0 : Number(form.paidInstallments),
        dueDayOfMonth:    parseInt(form.dueDayOfMonth),
        startDate:        form.startDate,
        category:         form.category,
        active:           true,
        amortization:     form.amortization,
        monthlyFeeCents:  form.feeCents.trim() === '' ? 0 as Centavos : toCentavos(form.feeCents),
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
          {field('totalCents',    'Valor total (R$)',     '0,00')}
          <div>
            <label htmlFor="amortization" className="block text-xs font-semibold text-quantum-fgMuted mb-1">Como é a parcela</label>
            <select
              id="amortization"
              value={form.amortization}
              onChange={e => setForm(f => ({ ...f, amortization: e.target.value as DebtAmortization }))}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/50"
            >
              <option value="price">Igual todo mês (Price)</option>
              <option value="sac">Diminui todo mês (SAC, comum em imóveis)</option>
            </select>
          </div>
          {sac
            ? field('balanceCents', 'Saldo devedor hoje (R$)', '0,00')
            : field('paidCents',    'Valor já pago (R$)',   '0,00')}
          {field('interestRate',  'Taxa de juros a.m. (%)', '1.85')}
          {sac && <p className="text-xs text-quantum-fgMuted">Se o contrato mostra a taxa ao ano, divida por 12: 6% ao ano vira 0,5.</p>}
          {field('feeCents',      'Seguro e taxas por mês (R$)', '0,00')}
          {field('installments',  'Nº de parcelas',      '12', 'number')}
          {field('paidInstallments', 'Parcelas já pagas', '0', 'number')}
          {field('dueDayOfMonth', 'Dia do vencimento',   '10', 'number')}
          {field('startDate',     'Data de início',      '', 'date')}

          <div>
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
          </div>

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
