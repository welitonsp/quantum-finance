import type { Transaction } from '../../shared/types/transaction';
import type { RhnetPreview } from './readRhnetPayslip';

type CreditRow = Pick<Transaction, 'id' | 'uid' | 'accountId' | 'date' | 'type' | 'value_cents' | 'source' | 'cardId' | 'isDeleted' | 'deletedAt' | 'fromAccountId' | 'toAccountId'>;
type Input = {
  payroll: Pick<RhnetPreview, 'gross' | 'net' | 'discounts'>;
  bank: { complete: boolean; uid: string; accountId: string; date: string; rows: readonly CreditRow[] };
  selectedId?: string;
};

export function isCivilDay(value: string): boolean {
  const parts = /^(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(value);
  if (!parts) return false;
  const [, year, month, day] = parts;
  return Number(day) <= new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

// A competência da folha não comprova a data do crédito.
// Sem histórico completo e confirmação de um registro existente, não há sugestão de vínculo.
export function previewPayrollCredit({ payroll, bank, selectedId }: Input) {
  const { gross, discounts, net } = payroll;
  if (![gross, discounts, net].every(x => Number.isSafeInteger(x) && x >= 0) || gross - discounts !== net) {
    return { status: 'invalid-payroll' } as const;
  }
  if (net === 0) return { status: 'no-credit-expected' } as const;
  if (!bank.complete || !bank.uid.trim() || !bank.accountId.trim() || !isCivilDay(bank.date)) {
    return { status: 'unconfirmed-history' } as const;
  }
  const candidates = bank.rows.filter(row =>
    row.uid === bank.uid && row.accountId === bank.accountId && row.date === bank.date &&
    (row.type === 'entrada' || row.type === 'receita') && row.source === 'ofx' &&
    row.value_cents === net && !row.isDeleted && (row.deletedAt === null || row.deletedAt === undefined) &&
    !row.cardId && !row.fromAccountId && !row.toAccountId && Boolean(row.id.trim()),
  );
  if (!candidates.length) return { status: 'not-found' } as const;
  if (candidates.length !== 1) return { status: 'ambiguous' } as const;
  const candidate = candidates[0]!;
  if (bank.rows.filter(row => row.id === candidate.id).length !== 1) return { status: 'ambiguous' } as const;
  if (selectedId !== candidate.id) return { status: 'review-required', transactionId: candidate.id } as const;
  return {
    status: 'confirmed-preview',
    accountId: bank.accountId,
    transactionId: candidate.id,
    analytics: { gross, withheld: discounts, net },
    // Nenhuma gravação: o líquido já está em Movimentações. Descontos são apenas analíticos.
    cashDeltaCents: 0,
  } as const;
}
