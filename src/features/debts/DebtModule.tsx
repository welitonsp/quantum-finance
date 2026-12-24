import { useState, useMemo, useCallback } from 'react';
import { Loader2, Plus, Trash2, CheckCircle2, TrendingDown, AlertCircle, CreditCard, Target, MinusCircle, RefreshCw } from 'lucide-react';
import { LoadingPage } from '../../shared/components/ui';
import {
  ModuleEmpty,
  ModuleGroupTitle,
  ModuleHeader,
  ModulePage,
  ModuleSection,
  SummaryTile,
  SummaryTiles,
  moduleEmptyButton,
  modulePrimaryButton,
} from '../../shared/components/ui/ModuleLayout';
import toast from 'react-hot-toast';

import {
  useDebts,
  debtInstallment,
  daysUntilDue,
  type Debt,
  type DebtAmortization,
  type DebtCategory,
  type DebtCreateDTO,
} from '../../hooks/useDebts';
import { formatBRL, toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import {
  compareDebtStrategies,
  type DebtStrategyInput,
  type DebtStrategyKind,
  type DebtStrategyResult,
} from '../../lib/debtStrategy';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { formatPercent } from '../../utils/formatters';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { buildCardDebts, sumCardDebts } from './cardDebts';
import CardDebtsSection, { type CardDebtsStatus } from './CardDebtsSection';
import DebtBalanceModal, { type DebtBalanceUpdate } from './DebtBalanceModal';
import DebtPaymentModal, { applyDebtPayment, type DebtPaymentInput } from './DebtPaymentModal';
import { DebtPaymentHistory, debtPaymentsEnabled, registerDebtPayment } from './debtPayments';
import DebtImportSuggestions from './DebtImportSuggestions';

// ─── Props ────────────────────────────────────────────────────────────────────
interface Props {
  uid: string;
  /** Cartões com métricas (de useCreditCards). Sem eles, a seção de cartões não aparece. */
  cards?: readonly CreditCardWithMetrics[];
  /** Se o saldo dos cartões pode ser mostrado (histórico completo e cartões confirmados). */
  cardsStatus?: CardDebtsStatus;
  /** Lote D: lançamentos para achar pagamentos de dívidas importados. */
  transactions?: readonly Transaction[];
}

// ─── Category labels ──────────────────────────────────────────────────────────
const CATEGORY_LABELS: Record<DebtCategory, string> = {
  emprestimo:      'Empréstimo',
  financiamento:   'Financiamento',
  cartao:          'Cartão de Crédito',
  cheque_especial: 'Cheque Especial',
  outro:           'Outro',
};

const CATEGORY_OPTIONS: DebtCategory[] = [
  'emprestimo', 'financiamento', 'cartao', 'cheque_especial', 'outro',
];

// ─── Color helpers ────────────────────────────────────────────────────────────
function debtStatusColor(debt: Debt): 'red' | 'green' | 'yellow' {
  if (debt.paidInstallments >= debt.installments) return 'green';
  const days = daysUntilDue(debt.dueDayOfMonth);
  if (days <= 5) return 'red';
  return 'yellow';
}

const STATUS_CLASSES: Record<'red' | 'green' | 'yellow', string> = {
  red:    'border-red-500/40 bg-red-500/5',
  green:  'border-green-500/40 bg-green-500/5',
  yellow: 'border-yellow-500/40 bg-yellow-500/5',
};

const BADGE_CLASSES: Record<'red' | 'green' | 'yellow', string> = {
  red:    'text-red-400 bg-red-500/10',
  green:  'text-green-400 bg-green-500/10',
  yellow: 'text-yellow-400 bg-yellow-500/10',
};

// ─── AddDebtModal ─────────────────────────────────────────────────────────────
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

function AddDebtModal({ onClose, onSave }: AddDebtModalProps) {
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

// ─── DebtRow ──────────────────────────────────────────────────────────────────
interface DebtRowProps {
  debt:         Debt;
  onMarkPaid:   (debt: Debt) => void;
  onAbate?:     (debt: Debt) => void;
  onUpdateBalance?: (debt: Debt) => void;
  onDelete:     (debt: Debt) => void;
  isProcessing: boolean;
  /** Lote C: mostra o histórico de pagamentos (só no Supabase). */
  historyUid?:  string | undefined;
}

function DebtRow({ debt, onMarkPaid, onAbate, onUpdateBalance, onDelete, isProcessing, historyUid }: DebtRowProps) {
  const color     = debtStatusColor(debt);
  const progress  = debt.installments > 0 ? debt.paidInstallments / debt.installments : 0;
  const installment = debtInstallment(debt);
  const isSac     = debt.amortization === 'sac';
  const dueDays   = daysUntilDue(debt.dueDayOfMonth);
  const dueLabel  = dueDays < 0
    ? `Venceu há ${Math.abs(dueDays)} ${dueDays === -1 ? 'dia' : 'dias'}`
    : dueDays === 0
      ? 'Vence hoje'
      : `Vence em ${dueDays} ${dueDays === 1 ? 'dia' : 'dias'}`;
  // Quitada pelas parcelas ou pelo saldo (um abatimento pode zerar o saldo antes da última parcela).
  const isPaid    = debt.paidInstallments >= debt.installments || debt.remainingCents <= 0;

  return (
    <div className={`relative rounded-xl border p-4 ${STATUS_CLASSES[color]} transition-colors`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 grow basis-full max-sm:pr-10 sm:basis-0">
          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
            <span className="break-words font-semibold text-quantum-fg">{debt.name}</span>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${BADGE_CLASSES[color]}`}>
              {CATEGORY_LABELS[debt.category]}
            </span>
            {isPaid && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-green-400 bg-green-500/10">
                Quitado
              </span>
            )}
          </div>
          <p className="text-xs text-quantum-fgMuted">{debt.creditor}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isPaid && onAbate && debt.remainingCents > 0 && (
            <button
              type="button"
              onClick={() => onAbate(debt)}
              disabled={isProcessing}
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl border border-blue-500/40 text-blue-400 hover:bg-blue-500/10 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" /> Abater pagamento
            </button>
          )}
          {!isPaid && onUpdateBalance && (
            <button
              type="button"
              onClick={() => onUpdateBalance(debt)}
              disabled={isProcessing}
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl text-quantum-fgMuted hover:text-quantum-fg text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Atualizar saldo
            </button>
          )}
          {!isPaid && (
            <button
              onClick={() => onMarkPaid(debt)}
              disabled={isProcessing}
              title="Registrar pagamento"
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl text-quantum-accent hover:bg-quantum-accent/10 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Paguei a parcela
            </button>
          )}
          <button
            onClick={() => onDelete(debt)}
            disabled={isProcessing}
            title="Excluir dívida"
            aria-label={`Excluir dívida ${debt.name}`}
            className="grid h-11 w-11 place-items-center rounded-xl text-red-400 max-sm:absolute max-sm:right-2 max-sm:top-2 hover:bg-red-500/10 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-3">
        <div className="flex justify-between text-xs text-quantum-fgMuted mb-1">
          <span>{debt.paidInstallments}/{debt.installments} parcelas pagas</span>
          <span>{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-1.5 bg-quantum-border rounded-full overflow-hidden">
          <div
            className="h-full rounded-full bg-quantum-accent"
            style={{ width: `${Math.min(progress * 100, 100)}%` }}
          />
        </div>
      </div>

      {/* Details row */}
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-quantum-fgMuted">
        <span>
          <span className="text-quantum-fg font-semibold">{formatBRL(debt.remainingCents)}</span> restante
        </span>
        <span>
          Parcela: <span className="text-quantum-fg font-semibold">{formatBRL(installment.totalCents)}</span>
        </span>
        <span>
          Juros: <span className="text-quantum-fg font-semibold">{isSac ? `${formatPercent(debt.interestRate * 1200, 2)} a.a.` : `${formatPercent(debt.interestRate * 100, 2)} a.m.`}</span>
        </span>
        <span className={color === 'red' ? 'text-red-400 font-semibold' : ''}>
          {dueLabel} (dia {debt.dueDayOfMonth})
        </span>
      </div>

      {!isPaid && (isSac || installment.feeCents > 0) && (
        <p className="mt-2 text-xs text-quantum-fgMuted">
          Da próxima parcela, {formatBRL(installment.principalCents)} abatem a dívida e {formatBRL(installment.interestCents)} são juros
          {installment.feeCents > 0 && `, mais ${formatBRL(installment.feeCents)} de seguro e taxas`}.
        </p>
      )}

      {historyUid && <DebtPaymentHistory uid={historyUid} debtId={debt.id} refreshKey={`${debt.remainingCents}:${debt.paidInstallments}`} />}
    </div>
  );
}

// ─── PayoffPlanner ──────────────────────────────────────────────────────────────
const STRATEGY_LABELS: Record<DebtStrategyKind, string> = {
  avalanche: 'Avalanche (maior juro primeiro)',
  snowball:  'Bola de neve (menor saldo primeiro)',
};

function monthsLabel(months: number): string {
  if (months <= 0) return '—';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} ${m === 1 ? 'mês' : 'meses'}`;
  if (m === 0) return `${y} ${y === 1 ? 'ano' : 'anos'}`;
  return `${y} ${y === 1 ? 'ano' : 'anos'} e ${m} ${m === 1 ? 'mês' : 'meses'}`;
}

function StrategyCard({ result, isRecommended, title }: { result: DebtStrategyResult; isRecommended: boolean; title?: string }) {
  return (
    <div className={`rounded-xl border p-4 space-y-2 ${isRecommended ? 'border-blue-500/40 bg-blue-500/5' : 'border-quantum-border bg-quantum-bg'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-quantum-fg">{title ?? STRATEGY_LABELS[result.strategy]}</span>
        {isRecommended && (
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-quantum-accent bg-quantum-accent/10">
            Recomendada
          </span>
        )}
      </div>
      {result.feasible ? (
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Prazo de quitação</span>
            <span className="text-sm font-semibold text-quantum-fg">{monthsLabel(result.months)}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Juros totais</span>
            <span className="text-sm font-semibold text-quantum-fg">{formatBRL(result.totalInterestCents)}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Total desembolsado</span>
            <span className="text-sm font-semibold text-quantum-fg">{formatBRL(result.totalPaidCents)}</span>
          </div>
          {result.order.length > 1 && (
            <p className="text-xs text-quantum-fgMuted pt-1 border-t border-quantum-border/60">
              Ordem: {result.order.map(o => o.name).join(' → ')}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-amber-400">{result.reason}</p>
      )}
    </div>
  );
}

function PayoffPlanner({ debts }: { debts: Debt[] }) {
  const [budgetRaw, setBudgetRaw] = useState('');

  const inputs = useMemo<DebtStrategyInput[]>(
    () => debts.map(d => {
      const { totalCents, feeCents } = debtInstallment(d);
      return {
        id: d.id,
        name: d.name,
        remainingCents: d.remainingCents,
        monthlyInterestRate: d.interestRate,
        // seguro e taxas não abatem a dívida: ficam fora do plano
        minPaymentCents: (totalCents - feeCents) as Centavos,
      };
    }),
    [debts],
  );
  const defaultBudgetCents = useMemo(
    () => inputs.reduce((sum, d) => sum + d.minPaymentCents, 0) as Centavos,
    [inputs],
  );
  const sacDebts = debts.filter(d => d.amortization === 'sac');

  const budgetCents = useMemo<Centavos>(() => {
    if (!budgetRaw.trim()) return defaultBudgetCents;
    try {
      const c = toCentavos(budgetRaw);
      return c > 0 ? c : defaultBudgetCents;
    } catch {
      return defaultBudgetCents;
    }
  }, [budgetRaw, defaultBudgetCents]);

  const comparison = useMemo(() => compareDebtStrategies(inputs, budgetCents), [inputs, budgetCents]);

  // Com uma dívida só, as duas estratégias são a mesma conta: mostra um quadro.
  const single = inputs.length === 1;
  const bothFeasible = comparison.avalanche.feasible && comparison.snowball.feasible;

  return (
    <ModuleSection
      title="Plano de Quitação"
      icon={Target}
      description={single
        ? 'Veja quando a dívida acaba e quanto ela custa em juros.'
        : 'Compare quitar primeiro o maior juro ou a menor dívida.'}
    >
      <div className="space-y-1.5">
        <label htmlFor="payoff-budget" className="block text-xs font-semibold text-quantum-fgMuted">
          Orçamento mensal para dívidas (R$)
        </label>
        <input
          id="payoff-budget"
          type="text"
          inputMode="decimal"
          placeholder={formatBRL(defaultBudgetCents).replace('R$', '').trim()}
          value={budgetRaw}
          onChange={e => setBudgetRaw(e.target.value)}
          className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50"
        />
        <p className="text-xs text-quantum-fgMuted">
          Vazio usa o mínimo estimado ({formatBRL(defaultBudgetCents)}). Aumente para acelerar a quitação.
        </p>
        {sacDebts.length > 0 && (
          <p className="text-xs text-quantum-fgMuted">
            Este plano mantém o pagamento sempre igual, sem seguro, taxas nem correção do saldo. A parcela de {sacDebts.map(d => d.name).join(', ')} diminui
            todo mês, então a sobra adianta a dívida e o prazo aqui fica menor que o do contrato.
          </p>
        )}
      </div>

      {single ? (
        <StrategyCard result={comparison.avalanche} isRecommended={false} title="Com esse pagamento por mês" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <StrategyCard result={comparison.avalanche} isRecommended={comparison.recommended === 'avalanche'} />
          <StrategyCard result={comparison.snowball} isRecommended={comparison.recommended === 'snowball'} />
        </div>
      )}

      {bothFeasible && comparison.interestSavingsCents > 0 && (
        <div className="flex items-start gap-2 text-xs bg-blue-500/5 border border-blue-500/20 rounded-xl p-3">
          <TrendingDown className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
          <span className="text-quantum-fg">
            A estratégia <span className="font-semibold">avalanche</span> economiza{' '}
            <span className="font-semibold text-blue-400">{formatBRL(comparison.interestSavingsCents)}</span> em juros
            {comparison.monthsDifference !== 0 && (
              <> e {comparison.monthsDifference > 0 ? 'antecipa' : 'atrasa'} a quitação em{' '}
                {Math.abs(comparison.monthsDifference)} {Math.abs(comparison.monthsDifference) === 1 ? 'mês' : 'meses'}</>
            )}
            {' '}em relação à bola de neve.
          </span>
        </div>
      )}
    </ModuleSection>
  );
}

// ─── DebtModule ───────────────────────────────────────────────────────────────
export default function DebtModule({ uid, cards, cardsStatus, transactions }: Props) {
  const { debts, loading, addDebt, updateDebt, deleteDebt } = useDebts(uid);
  const [isAddOpen,     setIsAddOpen]     = useState(false);
  const [processingId,  setProcessingId]  = useState<string | null>(null);
  // Excluir apaga a dívida e o histórico de parcelas: sempre pede confirmação.
  const [debtToDelete,  setDebtToDelete]  = useState<Debt | null>(null);
  // Lote B: abater pagamento digitado à mão.
  const [abateId,       setAbateId]       = useState<string | null>(null);
  // Sempre a versão atual da dívida: um pagamento feito em outra aba muda o saldo
  // enquanto o formulário está aberto, e o abate deve partir dele.
  const debtToAbate = useMemo(
    () => (abateId ? debts.find(d => d.id === abateId && d.active && d.remainingCents > 0) ?? null : null),
    [abateId, debts],
  );
  const [balanceId,     setBalanceId]     = useState<string | null>(null);
  const debtToUpdate = useMemo(() => (balanceId ? debts.find(d => d.id === balanceId) ?? null : null), [balanceId, debts]);
  const paymentsEnabled = debtPaymentsEnabled();
  const historyUid = paymentsEnabled && uid ? uid : undefined;

  // Only active debts shown by default; totals include all active
  const activeDebts = useMemo(() => debts.filter(d => d.active), [debts]);

  const totalRemainingCents = useMemo<Centavos>(
    () => activeDebts.reduce((sum, d) => (sum + d.remainingCents) as Centavos, 0 as Centavos),
    [activeDebts],
  );

  // Lote A: saldo a vencer dos cartões entra como a primeira dívida (só leitura).
  const cardDebts = useMemo(() => (cards && cardsStatus === 'ready' ? buildCardDebts(cards) : []), [cardsStatus, cards]);
  const cardsTotalCents = useMemo(() => sumCardDebts(cardDebts), [cardDebts]);

  const totalMonthlyPaymentCents = useMemo<Centavos>(() => {
    return activeDebts.reduce((sum, d) => {
      return (sum + debtInstallment(d).totalCents) as Centavos;
    }, 0 as Centavos);
  }, [activeDebts]);

  const handleMarkPaid = useCallback(async (debt: Debt) => {
    const remaining = debt.installments - debt.paidInstallments;
    if (remaining <= 0 || debt.remainingCents <= 0) return;
    setProcessingId(debt.id);
    try {
      const newPaid      = debt.paidInstallments + 1;
      const { principalCents } = debtInstallment(debt);
      if (paymentsEnabled) {
        // Pelo banco: guarda no histórico e a parcela do mês sai de Contas a pagar.
        const result = await registerDebtPayment(uid, {
          debtId: debt.id,
          amountCents: principalCents,
          countsInstallment: true,
          paidOn: todayLocalISO(),
          source: 'manual',
        });
        toast.success(result.active ? 'Pagamento registrado.' : 'Dívida quitada!');
        return;
      }
      const newRemaining = (debt.remainingCents - principalCents) as Centavos;
      const isNowPaid    = newPaid >= debt.installments || newRemaining <= 0;
      await updateDebt(debt.id, {
        paidInstallments: newPaid,
        remainingCents:   newRemaining,
        active:           !isNowPaid,
      });
      toast.success(isNowPaid ? 'Dívida quitada!' : 'Pagamento registrado.');
    } catch (err) {
      logSanitizedFirebaseError('debt_update', err);
      toast.error('Erro ao registrar pagamento.');
    } finally {
      setProcessingId(null);
    }
  }, [paymentsEnabled, uid, updateDebt]);

  const handleUpdateBalance = useCallback(async (debt: Debt, update: DebtBalanceUpdate) => {
    await updateDebt(debt.id, update);
    toast.success('Saldo atualizado.');
  }, [updateDebt]);

  const handleAbate = useCallback(async (debt: Debt, payment: DebtPaymentInput) => {
    setProcessingId(debt.id);
    try {
      if (paymentsEnabled) {
        // Lote C: o banco abate e guarda o histórico na mesma transação.
        const result = await registerDebtPayment(uid, {
          debtId: debt.id,
          amountCents: payment.amountCents,
          countsInstallment: payment.countsInstallment,
          paidOn: payment.paidOn,
          source: 'manual',
        });
        toast.success(result.active ? 'Pagamento abatido.' : 'Dívida quitada!');
        return;
      }
      const update = applyDebtPayment(debt, payment.amountCents, payment.countsInstallment);
      await updateDebt(debt.id, update);
      toast.success(update.active ? 'Pagamento abatido.' : 'Dívida quitada!');
    } catch (err) {
      logSanitizedFirebaseError('debt_update', err);
      throw err;
    } finally {
      setProcessingId(null);
    }
  }, [paymentsEnabled, uid, updateDebt]);

  const handleDelete = useCallback(async () => {
    if (!debtToDelete) return;
    const id = debtToDelete.id;
    setProcessingId(id);
    try {
      await deleteDebt(id);
      toast.success('Dívida removida.');
      setDebtToDelete(null);
    } catch (err) {
      logSanitizedFirebaseError('debt_delete', err);
      toast.error('Erro ao remover dívida.');
    } finally {
      setProcessingId(null);
    }
  }, [deleteDebt, debtToDelete]);

  const handleSave = useCallback(async (data: DebtCreateDTO) => {
    await addDebt(data);
  }, [addDebt]);

  if (loading) return <LoadingPage label="Carregando dívidas..." />;

  return (
    <ModulePage>
      <ModuleHeader
        icon={TrendingDown}
        title="Dívidas"
        subtitle="Gerencie e acompanhe todas as suas dívidas"
        actions={(
          <button type="button" onClick={() => setIsAddOpen(true)} className={modulePrimaryButton}>
            <Plus size={16} aria-hidden="true" /> Adicionar Dívida
          </button>
        )}
      />

      <SummaryTiles testId="dividas-resumo">
        <SummaryTile
          label="Dívida Total Restante"
          value={formatBRL((totalRemainingCents + cardsTotalCents) as Centavos)}
          hint={cardsTotalCents > 0 ? `Inclui ${formatBRL(cardsTotalCents)} dos cartões` : 'Soma de dívidas ativas'}
          mono
        />
        <SummaryTile
          label="Pagamento Mensal Estimado"
          value={formatBRL(totalMonthlyPaymentCents)}
          hint="Já com os juros de cada dívida"
          mono
        />
        <SummaryTile
          label="Dívidas Ativas"
          value={String(activeDebts.length)}
          hint={debts.length > activeDebts.length ? `${debts.length - activeDebts.length} já ${debts.length - activeDebts.length === 1 ? 'quitada' : 'quitadas'}` : 'Nenhuma quitada ainda'}
          tone="blue"
          wideOnMobile
        />
      </SummaryTiles>

      {cards !== undefined && cardsStatus !== undefined && <CardDebtsSection status={cardsStatus} cardDebts={cardDebts} />}

      {historyUid && transactions && activeDebts.length > 0 && (
        <DebtImportSuggestions uid={historyUid} debts={activeDebts} transactions={transactions} />
      )}

      {/* Debt list */}
      {activeDebts.length === 0 ? (
        <ModuleEmpty
          icon={CreditCard}
          message={cardDebts.length > 0 ? 'Nenhum empréstimo ou financiamento cadastrado' : 'Nenhuma dívida ativa'}
          hint="Cadastre uma dívida para acompanhar parcelas e quitação."
          action={(
            <button type="button" onClick={() => setIsAddOpen(true)} className={moduleEmptyButton}>
              <Plus size={14} aria-hidden="true" /> Cadastrar primeira dívida
            </button>
          )}
        />
      ) : (
        <div className="space-y-3">
          <ModuleGroupTitle icon={AlertCircle}>Dívidas Ativas</ModuleGroupTitle>
          <div className="quantum-fill-row">
            {activeDebts.map(debt => (
              <DebtRow
                key={debt.id}
                debt={debt}
                onMarkPaid={handleMarkPaid}
                onAbate={(d: Debt) => setAbateId(d.id)}
                onUpdateBalance={(d: Debt) => setBalanceId(d.id)}
                onDelete={setDebtToDelete}
                isProcessing={processingId === debt.id}
                historyUid={historyUid}
              />
            ))}
          </div>
        </div>
      )}

      {/* Plano de quitação depois das dívidas: primeiro o que se deve, depois a estratégia */}
      {activeDebts.length > 0 && (
        <PayoffPlanner debts={activeDebts} />
      )}

      {/* Paid-off debts */}
      {debts.filter(d => !d.active).length > 0 && (
        <div className="space-y-3">
          <ModuleGroupTitle icon={CheckCircle2} iconClassName="text-green-400">Quitadas</ModuleGroupTitle>
          <div className="quantum-fill-row">
            {debts.filter(d => !d.active).map(debt => (
              <DebtRow
                key={debt.id}
                debt={debt}
                onMarkPaid={handleMarkPaid}
                onDelete={setDebtToDelete}
                isProcessing={processingId === debt.id}
                historyUid={historyUid}
              />
            ))}
          </div>
        </div>
      )}

      {debtToUpdate && (
        <DebtBalanceModal debt={debtToUpdate} onClose={() => setBalanceId(null)} onConfirm={handleUpdateBalance} />
      )}

      {debtToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão da dívida"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4 animate-in fade-in duration-200"
        >
          <div className="bg-quantum-card w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-quantum-border">
            <h2 className="text-lg font-semibold text-quantum-fg">Excluir dívida?</h2>
            <p className="text-xs text-quantum-fgMuted mt-1">A dívida e o registro das parcelas pagas serão apagados. Não dá para desfazer.</p>
            <div className="bg-quantum-bg p-4 rounded-xl my-5 border border-quantum-border">
              <p className="text-sm font-semibold truncate text-quantum-fg">{debtToDelete.name}</p>
              <p className="text-xs font-mono text-red-400 mt-1">{formatBRL(debtToDelete.remainingCents)} restantes</p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDebtToDelete(null)}
                disabled={processingId === debtToDelete.id}
                className="flex-1 bg-quantum-bgSecondary text-quantum-fg font-semibold py-3 rounded-xl transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={processingId === debtToDelete.id}
                className="flex-1 bg-red-600 hover:bg-red-500 text-white font-semibold py-3 rounded-xl transition-colors disabled:opacity-50"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {isAddOpen && (
        <AddDebtModal onClose={() => setIsAddOpen(false)} onSave={handleSave} />
      )}
      {debtToAbate && (
        <DebtPaymentModal debt={debtToAbate} onClose={() => setAbateId(null)} onConfirm={handleAbate} />
      )}
    </ModulePage>
  );
}
