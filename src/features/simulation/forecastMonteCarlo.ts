// ─── Pure Monte Carlo engine — no Worker / DOM / Firebase dependencies ────────
// Importável em testes Node puros e no Web Worker sem alteração.
import { fromCentavos } from '../../shared/types/money';
import { occurrenceRegistered, scheduledDueDate } from './recurringDueDate';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { BusinessDayRule, CardInvoicePaymentOption } from '../../shared/types/transaction';

/**
 * Movimento com data conhecida (salário, recorrente, fatura): `day` é o
 * deslocamento a partir de hoje (0 = hoje … 29), `amount` em reais com sinal
 * (+ entra, − sai). Entra na trajetória no dia certo em vez de diluído na média.
 */
export interface ForecastEvent {
  day:    number;
  amount: number;
}

export interface ForecastMCInput {
  currentBalance: number;
  burnRate:       number;   // média diária de despesas (só o variável quando há eventos)
  expectedIncome: number;   // média diária de receitas (só o variável quando há eventos)
  volatility:     number;   // desvio-padrão diário das despesas
  events?:        ForecastEvent[];
}

export interface ForecastMCResult {
  success:         boolean;
  p5:              number;
  p10:             number;
  p50:             number;
  p90:             number;
  p95:             number;
  survivalRate:    number;   // % de simulações com saldo positivo no início e em todos os dias
  ruinProbability: number;   // 100 - survivalRate
}

const SIM_DAYS = 30;

/** Soma dos eventos por dia (0..29), ignorando dias fora da janela e valores inválidos. */
function eventsByDay(events: ForecastEvent[] | undefined): number[] {
  const perDay = new Array<number>(SIM_DAYS).fill(0);
  for (const ev of events ?? []) {
    if (!Number.isInteger(ev.day) || ev.day < 0 || ev.day >= SIM_DAYS) continue;
    if (!Number.isFinite(ev.amount)) continue;
    perDay[ev.day] = (perDay[ev.day] ?? 0) + ev.amount;
  }
  return perDay;
}

// ─── Seeded PRNG — Lehmer MINSTD, período ≈ 2.1 B ────────────────────────────

function makePrng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

// Box-Muller com clamp [-3, 3] (elimina outliers extremos)
function makeNormalClamped(rnd: () => number): () => number {
  return () => {
    const u1 = rnd() || Number.EPSILON;
    const u2 = rnd();
    const z  = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(-3, Math.min(3, z));
  };
}

// ─── Motor principal ──────────────────────────────────────────────────────────

/**
 * Simula 1 000 trajetórias de 30 dias com PRNG determinístico (seed = 42).
 * Retorna percentis P5/P10/P50/P90/P95 do saldo final, survivalRate e
 * ruinProbability. Sobrevive a trajetória com saldo estritamente positivo no início e em todos os dias:
 * quem recebe no dia 5 e paga o aluguel no dia 3 fica negativo no meio do mês
 * mesmo terminando positivo.
 */
export function runMonteCarloSimulation(input: ForecastMCInput): ForecastMCResult {
  const { currentBalance, burnRate, expectedIncome, volatility } = input;
  if (![currentBalance, burnRate, expectedIncome, volatility].every(Number.isFinite) || burnRate < 0 || volatility < 0) {
    throw new Error('Entradas inválidas na projeção de 30 dias.');
  }
  const scheduled = eventsByDay(input.events);

  // Volatilidade observada zero é um cenário determinístico, não ausência de dados.

  // Seed 42 reiniciada a cada chamada → determinismo total
  const rnd           = makePrng(42);
  const normalClamped = makeNormalClamped(rnd);

  const finals: number[] = [];
  let survivors = 0;

  for (let sim = 0; sim < 1_000; sim++) {
    let balance = currentBalance;
    let alwaysPositive = balance > 0;
    for (let day = 0; day < SIM_DAYS; day++) {
      // Despesa de consumo não pode se transformar em receita por ruído gaussiano.
      const expense = Math.max(0, burnRate + normalClamped() * volatility);
      balance += expectedIncome - expense + (scheduled[day] ?? 0);
      if (balance <= 0) alwaysPositive = false;
    }
    if (!Number.isFinite(balance)) throw new Error('Saldo inválido na projeção de 30 dias.');
    finals.push(balance);
    if (alwaysPositive) survivors += 1;
  }

  finals.sort((a, b) => a - b);
  const n   = finals.length;
  const pct = (p: number): number => finals[Math.min(Math.floor(n * p), n - 1)] ?? 0;

  const survivalRate = Math.round((survivors / n) * 100);

  return {
    success:         true,
    p5:  pct(0.05),
    p10: pct(0.10),
    p50: pct(0.50),
    p90: pct(0.90),
    p95: pct(0.95),
    survivalRate,
    ruinProbability: 100 - survivalRate,
  };
}

// ─── Eventos datados a partir de recorrentes e faturas ───────────────────────

export interface ForecastRecurringLike {
  startDate?: string;
  endDate?: string;
  active:             boolean;
  type?:              string | undefined;
  frequency?:         'mensal' | 'anual' | undefined;
  dueDay:             number;
  dueMonth?:          number | undefined;
  businessDayRule?:   BusinessDayRule | undefined;
  lastExecutedMonth?: string | undefined;
  value_cents?:       number | undefined;
}

export interface ForecastCardLike {
  metrics: {
    invoicePaymentOptions: ReadonlyArray<Pick<CardInvoicePaymentOption, 'status' | 'netCents' | 'dueDateISO'>>;
  };
}

function ym(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Próximos 30 dias: cada recorrente ativa ainda não lançada no mês (o lançamento
 * já entra no saldo de hoje quando acontece) e, de cada cartão, a fatura fechada
 * que ainda não venceu e a aberta, no vencimento de cada uma. Valores em reais com sinal. Dia 31 vira o último dia do mês;
 * a regra de dia útil mantém a mesma competência, como no agendador.
 */
export function buildForecastEvents(
  recurring: ForecastRecurringLike[],
  cards: ForecastCardLike[],
  today: Date = new Date(),
): ForecastEvent[] {
  const events: ForecastEvent[] = [];
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const lastDayInWindow = new Date(start.getFullYear(), start.getMonth(), start.getDate() + SIM_DAYS - 1);
  const lastMonthOffset = (lastDayInWindow.getFullYear() - start.getFullYear()) * 12 +
    lastDayInWindow.getMonth() - start.getMonth();

  for (const task of recurring) {
    if (!task.active || !Number.isSafeInteger(task.value_cents) || (task.value_cents ?? 0) <= 0) continue;
    const sign = task.type === 'entrada' ? 1 : -1;
    // A janela pode alcançar um terceiro mês quando atravessa fevereiro.
    for (let offset = 0; offset <= lastMonthOffset; offset++) {
      const monthStart = new Date(start.getFullYear(), start.getMonth() + offset, 1);
      if (task.frequency === 'anual' && task.dueMonth !== monthStart.getMonth() + 1) continue;
      if (occurrenceRegistered(task, ym(monthStart))) continue;
      const due = scheduledDueDate(monthStart, task);
      if (!due) continue;
      let day = Math.round((due.getTime() - start.getTime()) / 86_400_000);
      // venceu neste mês e ainda não foi lançada: conta como saída de hoje
      if (day < 0 && offset === 0) day = 0;
      if (day < 0 || day >= SIM_DAYS) continue;
      events.push({ day, amount: sign * fromCentavos(task.value_cents ?? 0) });
    }
  }

  // Subtrair datas civis em UTC preserva o número de dias mesmo na troca de horário.
  const startCivilMs = Date.parse(`${todayLocalISO(today)}T00:00:00Z`);
  for (const card of cards) {
    // Entre o fechamento e o vencimento, a maior conta do mês é a fatura fechada.
    // A vencida fica fora: o pagamento pode só não estar ligado a ela.
    for (const invoice of card.metrics.invoicePaymentOptions) {
      if (invoice.status !== 'open' && invoice.status !== 'closed') continue;
      const due = invoice.dueDateISO;
      if (!Number.isSafeInteger(invoice.netCents) || invoice.netCents <= 0 ||
          !due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
      const dueMs = Date.parse(`${due}T00:00:00Z`);
      if (!Number.isFinite(dueMs) || new Date(dueMs).toISOString().slice(0, 10) !== due) continue;
      const day = (dueMs - startCivilMs) / 86_400_000;
      if (day >= 0 && day < SIM_DAYS) {
        events.push({ day, amount: -fromCentavos(invoice.netCents) });
      }
    }
  }

  return events.sort((a, b) => a.day - b.day);
}
