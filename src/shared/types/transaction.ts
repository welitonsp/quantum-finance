/** Data em objeto, com conversão para milissegundos. */
export interface Timestamp { toMillis: () => number; toDate: () => Date }
import type { Centavos } from './money';
import type { AllowedCategory } from '../schemas/financialSchemas';

export type { AllowedCategory } from '../schemas/financialSchemas';

export type CanonicalTransactionType = 'entrada' | 'saida' | 'transferencia';
export type LegacyTransactionType = 'receita' | 'despesa';
export type TransactionType = CanonicalTransactionType | LegacyTransactionType;
export type ReconciliationStatus = 'reconciled';
export type ReconciliationSource = 'import';

/** Como a compra foi paga, pelo símbolo impresso na fatura do cartão. */
export type CardChannel = 'carteira_digital' | 'virtual' | 'cartao_senha';

export interface Transaction {
  id: string;
  description: string;
  /** Legacy display value. Never use as the canonical source for calculations. */
  value?: number;
  /** Canonical money amount in integer cents. */
  value_cents?: Centavos;
  schemaVersion?: number;
  type: TransactionType;
  category: AllowedCategory | string;
  date: string;
  account?: string;
  accountId?: string;
  cardId?: string;
  /** Final do cartão (físico, virtual ou adicional) que fez a compra, como na fatura. */
  cardFinal?: string;
  /** Nome impresso na fatura para esse final: quem usou o cartão. */
  cardHolder?: string;
  /** Ausente quando a fatura não traz símbolo ao lado da compra. */
  cardChannel?: CardChannel;
  /** Conta de origem em transferências. Ausente em transações normais. */
  fromAccountId?: string;
  /** Conta de destino em transferências (accountId de conta ou id de cartão). */
  toAccountId?: string;
  /** ID do grupo de parcelamento — presente em todas as parcelas do mesmo grupo. */
  installmentGroupId?: string;
  /** Índice da parcela dentro do grupo (1-based). */
  installmentIndex?: number;
  /** Número total de parcelas do grupo. */
  installmentCount?: number;
  /** Valor total original do grupo em centavos (para display). */
  installmentTotalCents?: Centavos;
  /** Liga as partes de um lançamento dividido entre categorias. */
  splitGroupId?: string;
  /** Valor antes da divisão — só no lançamento original, para a importação reconhecê-lo. */
  splitTotalCents?: Centavos;
  isRecurring?: boolean;
  tags?: string[];
  /** Observação livre da pessoa (até 500 caracteres). */
  notes?: string;
  /** Caminho do comprovante no Storage (bucket "comprovantes"). */
  receiptPath?: string;
  source?: 'csv' | 'ofx' | 'pdf' | 'manual';
  fitId?: string | null;
  importHash?: string;
  isDeleted?: boolean;
  deletedAt?: Timestamp | number | string | null;
  reconciliationStatus?: ReconciliationStatus;
  reconciliationSource?: ReconciliationSource;
  reconciledAt?: Timestamp | number | string | null;
  reconciledBy?: string;
  uid?: string;
  createdAt?: Timestamp | number | string | null;
  updatedAt?: Timestamp | number | string | null;
  /** Reserved audit field: ID of the history document paired with the last update. Used for future Rules enforcement via getAfter(). */
  _lastOpId?: string;
  /** Lowercase version of description written on create/update — enables server-side prefix search. */
  descriptionLower?: string;
  /** Client-computed statistical risk flag — not persisted. */
  riskScore?: 'normal' | 'elevated' | 'anomalous';
  /** Competência da parcela no formato YYYY-MM: mês em que a fatura é cobrada, respeitando o closingDay do cartão. */
  competencia?: string;
  /** YYYY-MM do período de fatura quitado. Presente apenas em transações de pagamento de fatura; exclui a transação do cálculo de fatura aberta. */
  paidInvoiceMonth?: string;
  /**
   * Calculado no app, nunca gravado: pagamento de fatura cuja fatura não tem
   * nenhuma compra lançada no Quantum. Enquanto for assim, o pagamento conta
   * como gasto (senão o mês parece mais barato do que foi). Ver lib/invoiceDetail.ts.
   */
  invoiceWithoutDetail?: boolean;
}

export interface ParsedTransaction extends Omit<Transaction, 'id' | 'uid' | 'createdAt' | 'updatedAt'> {
  id: string;
}

export interface RecurringTask {
  id: string;
  uid?: string;
  description: string;
  value_cents?: Centavos;
  value: number;
  category: AllowedCategory | string;
  /** Vigência civil inclusiva (AAAA-MM-DD). Ausente em contratos antigos. */
  startDate?: string;
  endDate?: string;
  dueDay: number;
  active: boolean;
  type?: TransactionType;
  frequency?: 'mensal' | 'anual';
  /** false: só vira lançamento quando o dono confirma o pagamento (Contas a pagar). Ausente = lança sozinha. */
  autoPost?: boolean;
  /** Mês de vencimento para tarefas anuais (1–12). Ignorado em tarefas mensais. */
  dueMonth?: number;
  /** Formato YYYY-MM — último mês em que esta tarefa foi materializada automaticamente. */
  lastExecutedMonth?: string;
  /** Conta de onde sai (ou onde entra) o lançamento automático. null = sem conta. */
  accountId?: string | null;
  /** Cartão onde a despesa fixa cai (vai para a fatura). Exclui accountId; só saída. */
  cardId?: string | null;
  /**
   * Vencimento em sábado, domingo ou feriado nacional (Supabase):
   * 'nenhum' mantém; 'postergar' vai ao próximo dia útil; 'antecipar' ao anterior.
   * Nos dois casos sem trocar de mês.
   */
  businessDayRule?: BusinessDayRule;
}

export type BusinessDayRule = 'nenhum' | 'antecipar' | 'postergar';

export interface Account {
  id: string;
  name: string;
  type: 'corrente' | 'poupanca' | 'investimento' | 'cartao' | 'divida';
  /**
   * Saldo em CENTAVOS inteiros após normalização pelo useAccounts.
   * NUNCA acessar diretamente para display — use fromCentavos().
   * Documentos legados (sem schemaVersion) são auto-convertidos no hook.
   */
  balance: Centavos;
  /**
   * Versão do schema deste documento. Documentos v2+ guardam balance em
   * centavos. Documentos sem este campo são legacy (balance em reais float)
   * e são normalizados em memória pelo useAccounts.
   */
  schemaVersion?: 2;
  /**
   * Saldo de abertura em centavos, na data `openingDate` (Supabase). `balance`
   * é o saldo de hoje: abertura + lançamentos da conta até hoje (cash_position).
   */
  openingBalance?: Centavos;
  /** Data do saldo de abertura (YYYY-MM-DD). */
  openingDate?: string;
  /** Investimento: data do último saldo informado, que é a base de `balance`. */
  informedOn?: string;
  createdAt?: Timestamp | number | null;
  updatedAt?: Timestamp | number | null;
}

export interface CreditCard {
  id: string;
  name: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  color: string;
  active: boolean;
  createdAt?: Timestamp | number | null;
  updatedAt?: Timestamp | number | null;
}

export interface CardFutureInvoice {
  /** Competência da fatura futura no formato YYYY-MM. */
  competencia: string;
  /** Fatura líquida projetada do mês em centavos inteiros. */
  netCents: Centavos;
}

/** Saldo calculado pelos lançamentos locais; não confirma saldo no emissor. */
export interface CardInvoicePaymentOption {
  competencia: string;
  netCents: Centavos;
  closingDateISO: string;
  dueDateISO: string | null;
  status: 'open' | 'closed' | 'past-due-date';
}

export interface CardMetrics {
  /** @deprecated use limitCents + formatBRL for display */
  limitVal: number;
  /** @deprecated use faturaCents + formatBRL for display */
  faturaAtual: number;
  /** Fatura atual em centavos inteiros (fonte canônica). */
  faturaCents: Centavos;
  /** Limite do cartão em centavos inteiros (fonte canônica). */
  limitCents: Centavos;
  /** Limite disponível considerando apenas a fatura atual (centavos inteiros). */
  disponivelCents: Centavos;
  /** @deprecated use disponivelCents + formatBRL for display */
  disponivel: number;
  compromisso: number;
  daysUntilDue: number;
  isOverLimit: boolean;
  alertLevel: 'safe' | 'warning' | 'critical';
  /** Parcelas previstas para a fatura aberta, ainda sem lançamento (lib/cardInstallments.ts). */
  plannedCurrentCents?: Centavos;
  /** Total comprometido em faturas futuras (lançado + parcelas previstas), em centavos inteiros. */
  committedFutureCents: Centavos;
  /** Fatura fechada que ainda vai vencer, líquida dos pagamentos, em centavos (0 fora da janela). */
  closedInvoiceCents?: Centavos;
  /** Vencimento da fatura fechada (YYYY-MM-DD) quando há saldo a pagar; senão null. */
  closedDueDateISO?: string | null;
  /** Total em aberto = fatura fechada a pagar + fatura atual + parcelas previstas nela + comprometido futuro, em centavos. */
  openTotalCents: Centavos;
  /** Limite EFETIVO = max(0, limite − total em aberto), em centavos (FASE C). */
  effectiveAvailableCents: Centavos;
  /** Faturas futuras já comprometidas, por competência (FASE C). */
  futureInvoices: CardFutureInvoice[];
  invoicePaymentOptions: CardInvoicePaymentOption[];
}

export interface CreditCardWithMetrics extends CreditCard {
  metrics: CardMetrics;
}

export interface ModuleBalance {
  saldo: number;
  receitas: number;
  despesas: number;
  patrimonio: number;
  dividas: number;
}

export interface ModuleBalances {
  geral: ModuleBalance;
  [key: string]: ModuleBalance;
}

export interface CategoryDataPoint {
  name: string;
  value: number;
  color: string;
}

export interface ImportResult {
  added: number;
  duplicates: number;
  invalid: number;
  /** Mesmo FITID, conta, valor e tipo já gravado com OUTRA data: não gravado, para conferência. */
  conflicts?: number;
}

export interface SummarySnapshot {
  uid: string;
  period: string;
  schemaVersion: 2;
  totalIncomeCents: Centavos;
  totalExpenseCents: Centavos;
  netCashflowCents: Centavos;
  assetBalanceCents: Centavos;
  liabilityBalanceCents: Centavos;
  transactionCount: number;
  generatedAt?: Timestamp | number | string | null;
}

export interface UserCategory {
  id: string;
  name: string;
  keywords: string[];
  category: AllowedCategory | string;
  createdAt?: Timestamp | number | null;
}

export interface SavingsGoal {
  id:           string;
  name:         string;
  /** Valor alvo em centavos inteiros. */
  targetCents:  Centavos;
  /** Valor acumulado atual em centavos inteiros (atualizado manualmente ou por cálculo). */
  currentCents: Centavos;
  /** Data limite ISO (YYYY-MM-DD), opcional. */
  deadline?:    string | null;
  emoji?:       string;
  createdAt?:   Timestamp | number | null;
  updatedAt?:   Timestamp | number | null;
}
