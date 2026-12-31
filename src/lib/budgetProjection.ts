import type { Transaction } from '../shared/types/transaction';
import { addCentavos, type Centavos } from '../shared/types/money';
import { budgetSpentCents } from '../utils/transactionUtils';

const key = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const zero = 0 as Centavos;

export function categorySpend(txs: readonly Transaction[], category: string, month: string) {
  const name = key(category);
  return txs.reduce((sum, tx) => {
    if (tx.isDeleted || tx.deletedAt || tx.date?.slice(0,7) !== month || key(tx.category) !== name) return sum;
    return addCentavos(sum, budgetSpentCents(tx));
  }, zero);
}

interface Sample { days: number; start: Centavos; rest: Centavos }
function typicalRest(samples: Sample[], until: number): Centavos {
  const values = samples.slice(until - 3, until).map(s => Math.max(0, s.rest)).sort((a,b) => a-b);
  return values[1] as Centavos;
}

function pace(spent: Centavos, day: number, days: number): Centavos {
  const estimate = Math.round(spent * days / day);
  return Number.isSafeInteger(estimate) ? estimate as Centavos : spent;
}

/** Reconstitui o mesmo dia nos últimos três meses. Cada previsão usa apenas os
 * três meses que a antecedem. Os erros são medidos contra o fechamento real. */
export function budgetProjection(txs: readonly Transaction[], category: string, today: string,
  spent: Centavos, complete: boolean) {
  const [year, month, day] = today.split('-').map(Number) as [number,number,number];
  const days = new Date(Date.UTC(year,month,0)).getUTCDate();
  const baseline = { cents: pace(spent,day,days), wins: 0 };
  if (!complete || day >= days || spent <= 0 || !key(category)) return baseline;
  const months = new Map<string, Sample>();
  for (let back = 6; back > 0; back--) {
    const end = new Date(Date.UTC(year,month-back,0));
    months.set(end.toISOString().slice(0,7), { days:end.getUTCDate(), start:zero, rest:zero });
  }
  const name = key(category);
  for (const tx of txs) {
    if (tx.isDeleted || tx.deletedAt || key(tx.category) !== name) continue;
    const date = (tx.date ?? '').slice(0,10);
    const sample = months.get(date.slice(0,7));
    if (!sample && date.slice(0,7) !== today.slice(0,7)) continue;
    if (!Number.isSafeInteger(tx.value_cents)) return baseline;
    const amount = budgetSpentCents(tx);
    if (!amount) continue;
    // Um lançamento futuro pode representar a própria compra prevista.
    if (!sample) {
      if (date > today) return baseline;
      continue;
    }
    if (Number(date.slice(8)) <= day) sample.start = addCentavos(sample.start,amount);
    else sample.rest = addCentavos(sample.rest,amount);
  }
  const samples = [...months.values()];
  if (samples.some(s => s.start < 0 || s.start + s.rest <= 0 || s.days <= day)) return baseline;
  // Não supor que uma despesa habitual já ocorreu se este mês ainda está
  // abaixo de todos os três inícios de mês usados na estimativa.
  if (samples.slice(-3).every(s => spent < s.start)) return baseline;
  let wins = 0, historicalError = 0, paceError = 0;
  for (let i = 3; i < samples.length; i++) {
    const s = samples[i]!;
    const actual = addCentavos(s.start,s.rest);
    const historical = Math.abs(typicalRest(samples,i) - s.rest);
    const linear = Math.abs(pace(s.start,day,s.days) - actual);
    if (historical < linear) wins++;
    historicalError += historical;
    paceError += linear;
  }
  const total = spent + typicalRest(samples,6);
  if (wins < 2 || historicalError >= paceError || !Number.isSafeInteger(total)) return baseline;
  return { cents: total as Centavos, wins };
}
