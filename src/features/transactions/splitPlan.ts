/**
 * splitPlan.ts — regras da tela "Dividir entre categorias" (puro, sem React).
 *
 * A primeira parte fica no lançamento original e recebe o que sobra; as outras
 * têm valor digitado. Tudo em centavos inteiros (toCentavos, Decimal.js).
 */
import { toCentavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import type { SplitPart } from '../../shared/services/supabase/transactionRepoSupabase';

export const MAX_SPLIT_PARTS = 20;

export interface SplitDraftPart {
  category: string;
  /** Valor como a pessoa digitou ("50", "50,00", "1.234,56"). Ignorado na 1ª parte. */
  amount: string;
}

export type SplitPlan =
  | { ok: true; parts: SplitPart[]; remainderCents: number }
  | { ok: false; message: string; remainderCents: number | null };

/** Só lançamentos comuns podem ser divididos: nada de transferência, parcela ou apagado. */
export function canSplitTransaction(tx: Pick<Transaction, 'id' | 'type' | 'fromAccountId' | 'toAccountId' | 'installmentGroupId' | 'isDeleted' | 'value_cents'> | null | undefined): boolean {
  if (!tx?.id) return false;
  if (tx.type !== 'entrada' && tx.type !== 'saida') return false;
  if (tx.fromAccountId || tx.toAccountId || tx.installmentGroupId || tx.isDeleted) return false;
  return typeof tx.value_cents === 'number' && tx.value_cents >= 2;
}

function parseAmount(raw: string): number | null {
  if (!raw.trim()) return null;
  try {
    const cents = toCentavos(raw);
    return cents > 0 ? cents : null;
  } catch {
    return null;
  }
}

export function planSplit(totalCents: number, draft: readonly SplitDraftPart[]): SplitPlan {
  if (draft.length < 2) return { ok: false, message: 'Adicione pelo menos mais uma parte.', remainderCents: null };
  if (draft.length > MAX_SPLIT_PARTS) {
    return { ok: false, message: `Divida em no máximo ${MAX_SPLIT_PARTS} partes.`, remainderCents: null };
  }
  const others: number[] = [];
  for (let i = 1; i < draft.length; i += 1) {
    const cents = parseAmount(draft[i]?.amount ?? '');
    if (cents === null) {
      return { ok: false, message: `Digite um valor maior que zero na parte ${i + 1}.`, remainderCents: null };
    }
    others.push(cents);
  }
  const remainderCents = others.reduce((left, cents) => left - cents, totalCents);
  if (remainderCents <= 0) {
    return { ok: false, message: 'As partes passam do valor do lançamento. Diminua algum valor.', remainderCents };
  }
  const missing = draft.findIndex(part => !part.category.trim());
  if (missing >= 0) {
    return { ok: false, message: `Escolha a categoria da parte ${missing + 1}.`, remainderCents };
  }
  const parts: SplitPart[] = draft.map((part, i) => ({
    category: part.category.trim(),
    valueCents: i === 0 ? remainderCents : (others[i - 1] as number),
  }));
  return { ok: true, parts, remainderCents };
}
