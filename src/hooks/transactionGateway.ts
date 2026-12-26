/**
 * transactionGateway.ts — acesso de leitura/criação usado pelo useTransactions.
 *
 * - subscribeWindow: janela em tempo real (busca, categoria, intervalo de datas
 *   ou mais recentes), limitada a PAGE_SIZE.
 * - loadOlder: página seguinte, a partir do cursor da página anterior.
 * - fetchOne: estado atual de uma transação (base do histórico de edição).
 * - create: insert com RLS e idempotência.
 */
import type { Transaction } from '../shared/types/transaction';
import { transactionGatewaySupabase } from '../shared/services/supabase/transactionRepoSupabase';

export interface WindowQuery {
  /** Busca por descrição (mín. 2 caracteres, já em minúsculas). */
  term?: string;
  /** Categoria exata (usada quando não há termo). */
  category?: string;
  /** Intervalo de datas YYYY-MM-DD inclusivo (usado sem termo/categoria). */
  dateFrom?: string;
  dateTo?: string;
}

export interface WindowPage {
  /** Transações da página (ainda não normalizadas; podem incluir excluídas). */
  docs: Transaction[];
  /** Quantas linhas a consulta devolveu (decide se há mais páginas). */
  rawCount: number;
  /** Cursor para loadOlder; null quando a página veio vazia. */
  cursor: unknown;
  /**
   * A janela já recarregou tudo o que foi carregado (janela + páginas antigas):
   * o hook descarta as páginas antigas guardadas, que podem estar desatualizadas.
   */
  coversLoaded?: boolean;
  /** Com `coversLoaded`: não há mais linhas além desta janela. */
  exhausted?: boolean;
}

export interface TransactionGateway {
  subscribeWindow: (
    uid: string,
    q: WindowQuery,
    onNext: (page: WindowPage) => void,
    onError: (err: unknown) => void,
  ) => () => void;
  loadOlder: (uid: string, cursor: unknown) => Promise<WindowPage>;
  fetchOne: (uid: string, id: string) => Promise<Transaction | null>;
  create: (uid: string, data: Partial<Transaction>, idempotencyKey: string) => Promise<string>;
  /** Novo id gerado no cliente (fila offline / criação idempotente). */
  newId: (uid: string) => string;
}

export const transactionGateway: TransactionGateway = transactionGatewaySupabase;
