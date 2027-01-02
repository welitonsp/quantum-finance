import type { Centavos } from '../shared/types/money';
import { useDebtsSupabase } from './supabase/useDebtsSupabase';

// ─── Public Types ─────────────────────────────────────────────────────────────

export type DebtCategory =
  | 'emprestimo'
  | 'financiamento'
  | 'cartao'
  | 'cheque_especial'
  | 'outro';

/** 'price' = parcela fixa; 'sac' = a parte que abate a dívida é fixa e a parcela diminui. */
export type DebtAmortization = 'price' | 'sac';

export interface Debt {
  id: string;
  uid: string;
  name: string;
  creditor: string;
  totalCents: Centavos;
  remainingCents: Centavos;
  interestRate: number;        // monthly rate, e.g. 0.0185 = 1.85% a.m.
  installments: number;        // total installments
  paidInstallments: number;
  /** Somente leitura. Pagamentos vinculados ao extrato e ainda não desfeitos. */
  readonly paymentTransactionIds?: readonly string[];
  dueDayOfMonth: number;       // day payment is due (1–31)
  startDate: string;           // YYYY-MM-DD
  category: DebtCategory;
  active: boolean;
  /** Ausente = 'price' (dívidas antigas). */
  amortization?: DebtAmortization;
  /** Seguro e taxas cobrados junto da parcela, que não abatem a dívida. */
  monthlyFeeCents?: Centavos;
  /** Valor combinado por mês, em dívida sem juros. O número de parcelas sai do saldo. */
  fixedPaymentCents?: Centavos | null;
  createdAt: string;
  updatedAt: string;
}

export type DebtCreateDTO = Omit<Debt, 'paymentTransactionIds' | 'id' | 'uid' | 'createdAt' | 'updatedAt'>;
export type DebtUpdateDTO = Partial<Omit<Debt, 'paymentTransactionIds' | 'id' | 'uid' | 'createdAt'>>;

export interface UseDebtsReturn {
  debts:       Debt[];
  loading:     boolean;
  error:       Error | null;
  readyForEstimates?: boolean;
  /** Lê de novo, para o botão "Tentar de novo" depois de uma falha. */
  refresh:     () => Promise<void>;
  addDebt:     (data: DebtCreateDTO) => Promise<string>;
  updateDebt:  (id: string, data: DebtUpdateDTO) => Promise<void>;
  deleteDebt:  (id: string) => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useDebts: (uid: string) => UseDebtsReturn =
  useDebtsSupabase;
