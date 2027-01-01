import { formatBRL, type Centavos } from '../../shared/types/money';

/** Situação calculada no banco (bills_of): a tela e o lembrete usam a mesma regra. */
export type BillStatus = 'a_vencer' | 'atrasada' | 'a_conferir' | 'paga';

export interface Bill {
  /** Única por ocorrência: a mesma conta aparece uma vez por mês. */
  key: string;
  /** 'divida' = parcela de uma dívida; o controle dela continua em Dívidas. */
  kind: 'conta' | 'cartao' | 'divida';
  refId: string;
  month: string;
  description: string;
  category: string;
  amountCents: Centavos;
  dueDate: string;
  status: BillStatus;
  paidOn: string | null;
  /** Referência explícita do pagamento, somente para conferência local. */
  transactionId?: string;
  /** Conta que o app lança sozinho no vencimento (débito automático). */
  autoPost: boolean;
  frequency: 'unica' | 'mensal' | 'anual';
  accountId: string | null;
  canUndo: boolean;
  /** Fatura ainda aberta: o valor pode mudar até fechar. */
  partial: boolean;
}

/** A última parcela da dívida só conta se quitar o saldo (regra do banco). */
export class FinalInstallmentError extends Error {
  constructor() {
    super('Esta é a última parcela: o valor precisa quitar o saldo da dívida. Para um pagamento parcial, use Dívidas.');
    this.name = 'FinalInstallmentError';
  }
}

const STATUSES: readonly BillStatus[] = ['a_vencer', 'atrasada', 'a_conferir', 'paga'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Linha de my_bills → conta. Formato inesperado é erro: não se esconde uma conta. */
export function mapBill(raw: unknown): Bill {
  const r = (raw ?? {}) as Record<string, unknown>;
  const amount = r['amount_cents'];
  if (typeof r['ref_id'] !== 'string' || typeof r['month'] !== 'string'
    || typeof amount !== 'number' || !Number.isSafeInteger(amount)
    || typeof r['due_date'] !== 'string' || !DATE.test(r['due_date'])
    || !STATUSES.includes(r['status'] as BillStatus)) {
    throw new Error('bill_shape_invalid');
  }
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  const frequency = r['frequency'];
  return {
    key: `${r['ref_id']}:${r['month']}`,
    kind: r['kind'] === 'cartao' || r['kind'] === 'divida' ? r['kind'] : 'conta',
    refId: r['ref_id'],
    month: r['month'],
    description: text(r['description']) ?? '',
    category: text(r['category']) ?? '',
    amountCents: amount as Centavos,
    dueDate: r['due_date'],
    status: r['status'] as BillStatus,
    paidOn: text(r['paid_on']),
    ...(typeof r['transaction_id'] === 'string' && r['transaction_id'] ? { transactionId: r['transaction_id'] } : {}),
    autoPost: r['auto_post'] === true,
    frequency: frequency === 'unica' || frequency === 'anual' ? frequency : 'mensal',
    accountId: text(r['account_id']),
    canUndo: r['can_undo'] === true,
    partial: r['partial'] === true,
  };
}

export interface BillGroups {
  late: Bill[];
  check: Bill[];
  upcoming: Bill[];
  paid: Bill[];
}

export function groupBills(bills: readonly Bill[]): BillGroups {
  const by = (status: BillStatus) => bills.filter(b => b.status === status);
  return {
    late: by('atrasada'),
    check: by('a_conferir'),
    upcoming: by('a_vencer'),
    paid: by('paga').sort((a, b) => (b.paidOn ?? b.dueDate).localeCompare(a.paidOn ?? a.dueDate)),
  };
}

export function sumBills(bills: readonly Bill[]): Centavos {
  return bills.reduce((total, b) => total + b.amountCents, 0) as Centavos;
}

function dayNumber(iso: string): number {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Frase curta da situação, sempre em texto (a cor é só reforço). */
export function billSituation(bill: Bill, today: string): string {
  if (bill.status === 'paga') return bill.paidOn ? `Paga em ${shortDate(bill.paidOn)}` : 'Paga';
  const days = dayNumber(bill.dueDate) - dayNumber(today);
  if (bill.status === 'atrasada') return days === -1 ? 'Atrasada há 1 dia' : `Atrasada há ${-days} dias`;
  if (bill.status === 'a_conferir') return `Venceu em ${shortDate(bill.dueDate)}, sem pagamento registrado`;
  if (days < 0) return 'Entra sozinha até amanhã';
  if (days === 0) return 'Vence hoje';
  if (days === 1) return 'Vence amanhã';
  return `Vence em ${days} dias`;
}

export function billDetail(bill: Bill): string {
  if (bill.kind === 'cartao') return bill.partial ? 'Fatura aberta, valor até agora' : 'Fatura do cartão';
  if (bill.kind === 'divida') return 'Parcela de Dívidas';
  const repeat = bill.frequency === 'unica' ? 'Uma vez' : bill.frequency === 'anual' ? 'Todo ano' : 'Todo mês';
  return bill.autoPost ? `${repeat} · débito automático` : repeat;
}

export function countLabel(count: number, cents: Centavos): string {
  return `${count} ${count === 1 ? 'conta' : 'contas'}, ${formatBRL(cents)}`;
}
