/**
 * competencia.ts — Fonte canônica do cálculo de competência (YYYY-MM) de uma
 * cobrança/parcela de cartão de crédito, rotulada pelo mês de FECHAMENTO.
 *
 * Regra de mercado: no dia do fechamento a fatura já fechou, então a compra
 * feita nesse dia vai para a PRÓXIMA fatura ("melhor dia de compra"). Só
 * `dia < fechamento` fica na fatura que fecha no mês da compra. Fechamento em
 * 29–31 num mês mais curto acontece no último dia do mês.
 *
 * É a mesma regra de `invoiceCompetenciaForDate` (cardProjection), que rotula
 * a mesma fatura pelo mês de INÍCIO da janela: as duas diferem sempre em
 * exatamente 1 mês, inclusive no dia do fechamento. Para parcelas, soma-se
 * `installmentIndex` meses à competência base.
 *
 * Zero I/O, zero dependências — 100% testável.
 */

/**
 * @param purchaseDateISO Data da compra no formato YYYY-MM-DD.
 * @param closingDay Dia de fechamento do cartão (1–31). `undefined` → sem
 *   deslocamento de fechamento (competência = mês da compra + índice).
 * @param installmentIndex Índice 0-based da parcela dentro do grupo.
 * @returns Competência no formato YYYY-MM.
 */
export function computeCompetencia(
  purchaseDateISO: string,
  closingDay: number | undefined,
  installmentIndex: number,
): string {
  const parts = purchaseDateISO.split('-').map(Number);
  const y = parts[0] ?? 2000;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;

  let baseYear = y;
  let baseMonth = m; // 1-based

  if (closingDay !== undefined && closingDay >= 1 && closingDay <= 31) {
    const diasNoMes = new Date(y, m, 0).getDate();
    const fechamentoEfetivo = Math.min(closingDay, diasNoMes);
    if (d >= fechamentoEfetivo) {
      baseMonth += 1;
      if (baseMonth > 12) { baseMonth = 1; baseYear += 1; }
    }
  }

  const totalMonths = (baseYear * 12 + (baseMonth - 1)) + installmentIndex;
  const resultYear  = Math.floor(totalMonths / 12);
  const resultMonth = (totalMonths % 12) + 1; // 1-based
  return `${resultYear}-${String(resultMonth).padStart(2, '0')}`;
}
