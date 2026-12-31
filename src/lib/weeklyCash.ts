// 12 semanas encerradas, da mais antiga à mais recente. O primeiro dia
// corresponde ao dia da semana de hoje. A janela não inclui o dia em curso.
export const CASH_DAYS = 84;

function distribute(daily: number, weights: number[]): number[] {
  const sum = weights.reduce((a,b) => a+b,0);
  const weekly = 7 * daily;
  let cumulative = 0;
  let assigned = 0;
  // Arredondar o acumulado preserva todos os centavos de uma semana.
  return weights.map((weight,i) => {
    cumulative += weight;
    const next = i === 6 ? weekly : Math.round(weekly * (cumulative / sum));
    const amount = next - assigned;
    assigned = next;
    return amount;
  });
}

function weightsAt(history: readonly number[], end: number) {
  const weights = Array<number>(7).fill(0);
  for (let i = end - 56; i < end; i++) weights[i%7] = weights[i%7]! + history[i]!;
  return weights;
}

/** Compara a distribuição de um mesmo total semanal com a divisão uniforme.
 * O que interessa para o saldo é o erro do gasto acumulado até cada dia. */
export function weeklyCash(history: readonly number[], daily: number): number[] | null {
  if (history.length !== CASH_DAYS || daily <= 0 || !Number.isSafeInteger(daily * 7)
    || history.some(n => !Number.isSafeInteger(n) || n < 0)
    || !Number.isSafeInteger(history.reduce((a,b) => a+b,0))) return null;
  for (let i = 0; i < CASH_DAYS; i += 7) {
    if (!history.slice(i,i+7).some(n => n > 0)) return null;
  }
  let wins = 0, uniformError = 0, weeklyError = 0;
  for (let i = 56; i < CASH_DAYS; i += 7) {
    // Em cada teste, apenas as oito semanas anteriores fornecem a estimativa.
    const weights = weightsAt(history,i);
    const average = Math.round(weights.reduce((a,b) => a+b,0) / 56);
    const candidate = distribute(average,weights);
    let actual = 0, predicted = 0, flat = 0, adaptive = 0;
    for (let j = 0; j < 7; j++) {
      actual += history[i+j]!;
      predicted += candidate[j]!;
      flat += Math.abs(actual - average * (j+1));
      adaptive += Math.abs(actual - predicted);
    }
    if (adaptive < flat) wins++;
    uniformError += flat;
    weeklyError += adaptive;
  }
  if (wins < 3 || weeklyError >= uniformError) return null;
  const weights = weightsAt(history,CASH_DAYS);
  return distribute(daily,[...weights.slice(1),weights[0]!]); // amanhã primeiro
}
