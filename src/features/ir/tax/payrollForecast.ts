/** Cenário local de uma fonte e um ano. Valores em centavos, sem 13º ou exclusivos. */
export type PayrollAmounts = Readonly<{
  taxableIncomeCents: number;
  withholdingCents: number;
  officialPensionCents: number;
}>;

/** Novo valor mensal a partir de um mês ainda não pago (aumento ou redução informados). */
export type PayrollChange = PayrollAmounts & Readonly<{ fromMonth: number }>;

const valid = (value: number) => Number.isSafeInteger(value) && value >= 0;

// O realizado inclui extras já pagos. Só a parcela recorrente confirmada se repete.
// Exigir a sequência completa de janeiro até o corte evita projetar lacunas passadas.
// A mudança vale de fromMonth até dezembro; antes dela, segue a parcela recorrente.
export function projectPayroll(
  throughMonth: number,
  realized: readonly (PayrollAmounts & { month: number })[],
  recurring: PayrollAmounts,
  variable?: PayrollAmounts,
  change?: PayrollChange,
) {
  if (!Number.isInteger(throughMonth) || throughMonth < 1 || throughMonth > 12 ||
      realized.length !== throughMonth) return null;
  if (change && (!Number.isInteger(change.fromMonth) || change.fromMonth <= throughMonth || change.fromMonth > 12)) return null;
  const before = change ? change.fromMonth - 1 - throughMonth : 12 - throughMonth;
  const after = 12 - throughMonth - before;

  const actual = { taxableIncomeCents: 0, withholdingCents: 0, officialPensionCents: 0 };
  const future = { ...actual };
  const annual = { ...actual };
  for (const key of ['taxableIncomeCents', 'withholdingCents', 'officialPensionCents'] as const) {
    const extra = variable ? variable[key] : 0;
    if (!valid(extra) || (throughMonth === 12 && extra > 0) || !valid(recurring[key])) return null;
    if (change && !valid(change[key])) return null;
    for (let i = 0; i < throughMonth; i++) {
      const row = realized[i];
      if (!row || row.month !== i + 1 || !valid(row[key])) return null;
      actual[key] += row[key];
    }
    future[key] = recurring[key] * before + (change ? change[key] * after : 0) + extra;
    annual[key] = actual[key] + future[key];
    if (!valid(annual[key])) return null;
  }
  return { actual, future, annual };
}
