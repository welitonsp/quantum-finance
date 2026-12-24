/**
 * Várias fontes pagadoras no mesmo ano (TX01). O ajuste anual soma todas; cada uma
 * continua separada no guia, porque a declaração pede uma linha por CNPJ.
 */
export interface PayerIncome {
  /** Só para a pessoa se localizar na tela. Não é gravado. */
  name: string;
  taxableCents: number;
  withholdingCents: number;
  officialPensionCents: number;
  decimoCents: number;
  decimoWithholdingCents: number;
}

export type PayerTotals = Omit<PayerIncome, 'name'>;

/** Soma em centavos inteiros; null quando o total passa do intervalo exato. */
export function sumPayers(payers: readonly PayerIncome[]): PayerTotals | null {
  const sum = (field: keyof PayerTotals) => payers.reduce((total, payer) => total + payer[field], 0);
  const totals: PayerTotals = {
    taxableCents: sum('taxableCents'), withholdingCents: sum('withholdingCents'),
    officialPensionCents: sum('officialPensionCents'), decimoCents: sum('decimoCents'),
    decimoWithholdingCents: sum('decimoWithholdingCents'),
  };
  return Object.values(totals).every(Number.isSafeInteger) ? totals : null;
}

export function payerLabel(index: number, name: string): string {
  const clean = name.trim();
  return clean ? `Fonte ${index + 1} · ${clean}` : `Fonte ${index + 1}`;
}
