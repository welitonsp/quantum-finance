// src/hooks/useAccounts.ts
// Hook de contas, em centavos inteiros.
import type { Account } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { useAccountsSupabase } from './supabase/useAccountsSupabase';

// ─── Public API ───────────────────────────────────────────────────────────────

export interface AccountBalanceSnapshot {
  date: string;
  revision: number;
  completeAccountList: boolean;
  byAccount: ReadonlyMap<string, Centavos>;
}

export interface UseAccountsReturn {
  accounts:        Account[];
  loadingAccounts: boolean;
  /** A última leitura das contas falhou: lista vazia não quer dizer "sem contas". */
  accountsLoadFailed?: boolean;
  /** balance VEM em REAIS (float). Hook converte para centavos antes do write. */
  addAccount:      (data: AddAccountInput) => Promise<string>;
  /** balance opcional em REAIS. Outros campos passam direto. */
  updateAccount:   (id: string, data: UpdateAccountInput) => Promise<void>;
  removeAccount:   (id: string) => Promise<void>;
  /**
   * Líquido de hoje dos lançamentos sem conta (entradas − saídas, sem compras no
   * cartão), em centavos.
   */
  unassignedCashCents?: Centavos;
  /** Leitura calculada por conta; null é indisponível, undefined é backend legado. */
  accountBalanceSnapshot?: AccountBalanceSnapshot | null;
  /** Snapshot do dia, da sessão atual, com todas as contas e saldo sem conta válidos. */
  cashPositionReady?: boolean;
  /** Revisão da lista integral de contas, apenas na homologação local. */
  manualCashReviewRevision?: string | undefined;
}

export interface AddAccountInput {
  name:    string;
  type:    Account['type'];
  /** Em REAIS (float). Será convertido para centavos no write. */
  balance: number;
  /** Data do saldo informado (YYYY-MM-DD). Supabase; padrão: hoje. */
  openingDate?: string;
}

export interface UpdateAccountInput {
  name?:    string;
  type?:    Account['type'];
  /** Em REAIS (float). Será convertido para centavos se presente. */
  balance?: number;
  /** Data do saldo informado (YYYY-MM-DD). Supabase. */
  openingDate?: string;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useAccounts: (uid: string, verifyBalanceCoverage?: boolean) => UseAccountsReturn =
  useAccountsSupabase;
