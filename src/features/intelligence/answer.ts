import { categorySpend, budgetProjection } from '../../lib/budgetProjection';
import type { Continuation, PurchaseReference } from './continuity';
import { formatBRL as brl, type Centavos } from '../../shared/types/money';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { computeCashflowTimeline, firstNegativeDate, usesWeeklyCash } from '../../lib/cashflowTimeline';
import { detectarTarifas } from '../../lib/antiTarifaEngine';
import { withCarryOver } from '../../lib/budgetCarryOver';
import { budgetSpentCents, isIncome } from '../../utils/transactionUtils';
import { parseTxDate, todayLocalISO } from '../../shared/lib/txDate';
import { occurrenceRegistered, scheduledDueDate } from '../simulation/recurringDueDate';
import { buildMonthlyDebts } from '../bills/monthlyDebt';
import { nextPayrollPayment } from '../remuneracao/payrollReference';
import { readPayrollPref } from '../remuneracao/payrollPayDay';
import { readHidden } from '../recurring/hiddenBills';
import { buildSimulationHistory } from '../simulation/simulationHistory';
import { gemeloData } from '../simulation/useGemeloData';
import { buildNonMonthly, shiftMonth } from '../planning/nonMonthly/nonMonthly';
import { contracts, provision } from '../planning/preventionEngine';
import { taggedFlow } from '../planning/lifeCalculations';
import { MARKET_BUDGET_CATEGORY, summarizeMarketMonth } from '../shopping/lib/marketBudget';
import { buildSeries, measurePeriod, mergeSeries } from '../investments/performance';
import { lastTaxSimulation } from '../ir/tax/taxChat';
import { mapAuditTimelineRow } from '../../hooks/supabase/useAuditLogsSupabase';
import { priority, unavailable, dateBR, fold, type DecisionContext, type Topic } from './decisions';
import { records, type Sources } from './records';
import { purchaseAnswer, validPower } from './purchase';
import type { SpendingPowerSnapshot } from '../ai-chat/spendingPowerAnswer';

export interface Question {
  uid: string;
  topic: Topic;
  follow?: Continuation | null;
  onPurchase?: (reference: PurchaseReference) => void;
  text: string;
  period: string;
  context: DecisionContext;
  power: SpendingPowerSnapshot | null | undefined;
  signal: AbortSignal;
}
const sum = (values: number[]) => values.reduce((a,b) => {
  if (!Number.isSafeInteger(b) || !Number.isSafeInteger(a + b)) throw Error('amount');
  return a+b;
}, 0);
const balance = (n: number) => n < 0 ? 'faltam ' + brl(-n) : 'sobram ' + brl(n);
const join = (...lines: (string | undefined)[]) => lines.filter(Boolean).join('\n\n');

export async function answer(q: Question, sources: Sources = records(q.uid,q.signal)): Promise<string> {
  const { topic, period, text, context } = q;
  const debtPart = q.power?.debtCommitmentsCents;
  const power = q.power?.commitmentsIssue || (debtPart !== undefined
    && (!Number.isSafeInteger(debtPart) || debtPart < 0 || debtPart > q.power!.pendingCommitmentsCents)) ? null : q.power;
  const { today, transactions, accounts, tasks, cards, debts, invoices, cash, assetsCents } = context;
  const month = today.slice(0,7);
  const query = fold(text);
  const months = 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
  const named = months.filter(name => query.split(/\W+/).includes(name));
  const year = /\b(20\d\d)\b/.exec(query)?.[1];
  const monthly = ['market','budget','business','notes','report','calendar'].includes(topic);
  if (monthly && (named.length > 1 || (year && !named.length) || /\b(?:ano|trimestre|semestre|semana)\b|\d\/\d/.test(query)))
    return 'Consigo consultar um mês por vez. Informe o mês por extenso e o ano.';
  const periodKey = named[0] ? (year ?? period.slice(0,4)) + '-' + String(months.indexOf(named[0])+1).padStart(2,'0')
    : /\b(?:mes que vem|proximo mes)\b/.test(query) ? shiftMonth(month,1)
    : /\b(este|nesse|neste) mes\b/.test(query) ? month : /\bmes passado\b/.test(query) ? shiftMonth(month,-1) : period;
  const obligations = async () => {
    if (!tasks || !cards || !debts || invoices === null || context.bills === null) throw Error('coverage');
    return buildMonthlyDebts({ today, bills: context.bills ?? await sources.bills(), transactions, tasks, cards, debts, hiddenKeys: readHidden() });
  };
  if (q.signal.aborted || !q.uid) return unavailable;
  switch (topic) {
    case 'scenario': {
      const scenario = context.scenario;
      if (!scenario) return 'Abra o resultado de um cálculo de veículo, imóvel, seguro ou aposentadoria no Planejamento e faça a pergunta com a simulação aberta.';
      if (!validPower(power)) return unavailable;
      return join(scenario.label + ' · ' + brl(scenario.monthly) + ' por mês na simulação aberta.',
        'Se esse valor for adicional e sair hoje, ' + balance(power.availableCents - scenario.monthly) +
        ' dos ' + brl(power.availableCents) + ' livres. Confira se algum custo já está nas contas do mês. O resultado de hoje não garante os meses seguintes.');
    }
    case 'purchase': return purchaseAnswer(text,context,power,obligations,q.follow,q.onPurchase);
    case 'overview': {
      const lines: string[] = [];
      if (validPower(power)) lines.push('Hoje · ' + (power.availableCents < 0
        ? 'faltam ' + brl(-power.availableCents) + ' para os compromissos considerados. Confira os vencimentos antes de gastar.'
        : brl(power.availableCents) + ' livres após os descontos do painel.'));
      else lines.push('Saldo livre ainda não confirmado em Hoje.');
      const ledger = await obligations().catch(() => null);
      const due = ledger?.months.flatMap(m => m.items).filter(i => i.status !== 'paga' && i.group !== 'prevista')
        .sort((a,b) => a.dueDate.localeCompare(b.dueDate))[0];
      if (!ledger) lines.push('Não foi possível conferir os vencimentos.');
      else if (ledger.uncheckedBefore) lines.push('Confira ' + ledger.uncheckedBefore + ' conta(s) de meses anteriores sem baixa em Contas a pagar.');
      else if (due) lines.push('Contas a pagar · ' + due.description + ' (' + brl(due.cents) + ') em ' + dateBR(due.dueDate) +
        (due.dueDate < today ? '. Confira se já pagou.' : '. Confira o pagamento. Não descontei esse valor de novo.'));
      const review = tasks && priority(tasks,transactions,today);
      const tax = lastTaxSimulation(q.uid);
      if (tax?.incompleteYear || tax?.missingCount) lines.push('IR · há dados pendentes na simulação de ' + tax.calendarYear + '. Não conte com a restituição no caixa.');
      else if (review) lines.push(review.title + '. ' + review.detail);
      return join(...lines);
    }
    case 'payday': {
      if (!validPower(power)) return unavailable;
      const payrolls = await sources.payroll();
      const next = payrolls.filter(p => p.reference >= shiftMonth(month,-2) && p.reference <= month)
        .flatMap(p => nextPayrollPayment(today,p,readPayrollPref(q.uid,p.label,false).day) ?? [])
        .sort((a,b) => a.date.localeCompare(b.date))[0];
      if (!next) return 'Não encontrei folha recente com dia de pagamento definido. Confira o dia em Remuneração.';
      const ledger = await obligations();
      const open = ledger.months.flatMap(m => m.items).filter(i => i.status !== 'paga' && i.dueDate < next.date);
      if (ledger.uncheckedBefore || open.some(i => i.status === 'a_conferir')) return 'Há pagamentos sem confirmação. Confira as baixas em Contas a pagar antes de estimar o saldo até o salário.';
      const due = sum(open.map(i => i.cents));
      const estimated = sum(open.filter(i => i.group === 'prevista').map(i => i.cents));
      return join('Antes de ' + dateBR(next.date) + ', data prevista pela folha de ' + dateBR(next.reference) + ', há ' +
        brl(due) + ' em compromissos em aberto' + (estimated ? ' (inclui ' + brl(estimated) + ' estimados pelo extrato)' : '') + '.',
        'Partindo de ' + brl(power.saldoCents) + ' antes dos descontos de Hoje, ' + balance(power.saldoCents-due) +
        '. Não incluí o salário, outras entradas ou novos gastos. Confira as baixas para evitar duplicidade.');
    }
    case 'calendar': {
      const ledger = await obligations().catch(() => null);
      if (!ledger) return unavailable;
      const selected = ledger.months.find(m => m.month === periodKey);
      if (!selected) return unavailable;
      const pending = selected.items.filter(i => i.status !== 'paga').sort((a,b) => a.dueDate.localeCompare(b.dueDate));
      if (/\b(?:vencidas|atrasadas)\b/.test(query)) {
        const late = pending.filter(i => i.dueDate < today && i.group !== 'prevista');
        return join('Vencidas sem baixa em ' + dateBR(selected.month) + ' · ' + brl(sum(late.map(i => i.cents))) + '.',
          ledger.uncheckedBefore ? 'Há meses anteriores a conferir fora da soma.' : undefined,
          ...late.slice(0,3).map(i => dateBR(i.dueDate) + ' · ' + i.description + ' · ' + brl(i.cents)));
      }
      return join('Contas a pagar · ' + dateBR(selected.month) + ' · ' + brl(selected.openCents) + ' em aberto, incluindo ' +
        brl(sum(pending.filter(i => i.group === 'prevista').map(i => i.cents))) + ' em estimativas do extrato.',
        ledger.uncheckedBefore ? ledger.uncheckedBefore + ' conta(s) de meses anteriores a conferir fora da soma.' : undefined,
        ...pending.slice(0,3).map(i => dateBR(i.dueDate) + ' · ' + i.description + ' · ' + brl(i.cents) + (i.group === 'prevista' ? ' (estimativa)' : '')));
    }
    case 'debt': {
      if (!debts) return unavailable;
      const active = debts.filter(d => d.active && d.remainingCents > 0).sort((a,b) => b.interestRate-a.interestRate);
      const first = active[0];
      return first ? join('Dívidas · saldo devedor de ' + brl(sum(active.map(d => d.remainingCents))) + ' nos contratos ativos, fora das faturas.',
        first.interestRate > 0 ? 'Maior taxa mensal cadastrada em ' + first.name + ' (' + (first.interestRate*100).toLocaleString('pt-BR',{ maximumFractionDigits:4 }) + '%). Compare o custo de quitação antes de antecipar.' : undefined)
        : 'Nenhuma dívida ativa com saldo positivo no cadastro de Dívidas.';
    }
    case 'cards':
      return cards && invoices !== null ? 'Cartões · ' + brl(invoices) + ' em faturas abertas. O limite disponível não entra como renda.' : unavailable;
    case 'worth': {
      if (!accounts || !debts || invoices === null || assetsCents === null) return unavailable;
      const total = sum([...accounts.map(a => a.balance),assetsCents]);
      const liabilities = sum([...debts.filter(d => d.active).map(d => d.remainingCents),context.cardOwed ?? invoices]);
      return 'Patrimônio líquido de ' + brl(total-liabilities) + '. Contas e bens somam ' + brl(total) + ', dos quais ' + brl(assetsCents) +
        ' são bens. Faturas e dívidas ativas somam ' + brl(liabilities) + '. Bens não entram no saldo livre.';
    }
    case 'forecast': {
      const issue = context.commitmentsIssue ?? q.power?.commitmentsIssue;
      if (issue) return 'A projeção está pausada. ' + (issue === 'loading'
        ? 'Aguarde a conferência das contas e parcelas.'
        : issue === 'unavailable'
          ? 'Não foi possível conferir as contas e parcelas.'
          : 'Confira possíveis pagamentos e compromissos em Contas a pagar antes de estimar a data de risco.');
      if (!tasks || !cards || !debts || cash === null || invoices === null) return unavailable;
      // A série atual de 90 dias não inclui as parcelas das dívidas nem vencimentos
      // de hoje/anteriores. Não informe data precisa quando a cobertura é incompleta.
      if (context.bills === null || (context.bills !== undefined
        && (debts.some(d => d.active && d.remainingCents > 0 && !isPayrollLoanDebt(d))
          || context.bills.some(b => b.status !== 'paga' && (b.kind === 'divida' || b.dueDate <= today || b.status === 'a_conferir'))))) {
        return 'A projeção está pausada para evitar uma data de risco incompleta. Confira as parcelas e os vencimentos em Contas a pagar.';
      }
      const reference = parseTxDate(today);
      const missingDatedIncome = tasks.some(task => {
        if (task.active === false || !isIncome(task.type ?? '') || occurrenceRegistered(task, month)) return false;
        if (task.frequency === 'anual' && (task.dueMonth ?? 1) !== reference.getMonth() + 1) return false;
        const due = scheduledDueDate(new Date(reference.getFullYear(), reference.getMonth(), 1), task);
        return due !== null && todayLocalISO(due) <= today;
      });
      if (missingDatedIncome) return 'A projeção está pausada: há receita prevista para hoje ou antes ainda sem registro. Confira o recebimento antes de estimar a data de risco.';
      const history = buildSimulationHistory(transactions,month);
      if (!history.stats) return 'Histórico insuficiente para projetar o caixa. Confira os meses encerrados.';
      const dna = gemeloData({ recurringTasks: tasks, creditCards: cards, debts, transactions, confirmedCashBasis:true,
        historicalIncomeCents: history.stats.receitaTotalCents as Centavos, historicalExpenseCents: history.stats.despesaTotalCents as Centavos },today);
      if (dna.hasUnverifiedClosedInvoices || dna.hasUnverifiedPaymentDates) return unavailable;
      const timeline = computeCashflowTimeline({ currentBalanceCents: cash, transactions, recurringTasks: tasks, cards, today, historyComplete:true, daysAhead:90, incomeScenario:'median' });
      const risk = firstNegativeDate(timeline);
      return join(risk ? 'A Timeline estima caixa negativo em ' + dateBR(risk) + '. Confira os pagamentos anteriores a essa data.'
        : 'A Timeline não sinaliza caixa negativo nos próximos 90 dias no cenário mediano.',
        usesWeeklyCash(timeline) ? 'Distribuí os gastos variáveis de caixa pelo dia da semana. O padrão teve erro acumulado menor em pelo menos 3 das 4 semanas testadas. O total semanal foi mantido.' : undefined,
        'Gêmeo Financeiro · parcelas mensais de dívidas de ' + brl(dna.debtPaymentsCents) + '. A Timeline pode não incluir dívidas sem lançamento. Não somei os dois cenários nem usei o saldo livre como caixa inicial.');
    }
    case 'business': {
      const f = taggedFlow(transactions,periodKey,today);
      return join('Movimentações com etiquetas em ' + dateBR(periodKey) + ' · resultado do MEI ' + brl(f.income-f.costs) +
        ' (' + brl(f.income) + ' de entradas e ' + brl(f.costs) + ' de gastos líquidos). Benefícios pessoais separados de ' + brl(f.benefits) + '.',
        f.ambiguous ? 'Confira ' + f.ambiguous + ' lançamento(s) com etiquetas conflitantes ou valor ausente.' : undefined);
    }
    case 'season': {
      const plan = buildNonMonthly(transactions,today);
      if (!plan) return 'Planejamento precisa de pelo menos seis meses encerrados com movimentações para estimar gastos sazonais.';
      if (!plan.items.length) return 'Não identifiquei picos sazonais nos meses analisados.';
      return 'Planejamento · pelos picos em ' + plan.window.length + ' meses, a referência mensal é ' + brl(plan.monthlyReserveCents) +
        '. Confira ' + plan.items[0]!.category + ' e se já separou esse valor. Nada foi descontado do saldo.';
    }
    case 'contracts': {
      if (!tasks) return unavailable;
      const found = contracts(tasks,transactions,today).filter(r => !query.includes('seguro') || fold(r.task.description).includes('seguro'));
      return found.length ? join(...found.slice(0,3).map(r => r.task.description +
        (r.rise ? ' · possível aumento de ' + brl(r.rise.before) + ' para ' + brl(r.rise.now) + '. Se durar um ano, mais ' + brl(r.rise.annual) + '.' : '') +
        (r.task.endDate ? ' Vigência até ' + dateBR(r.task.endDate) + '.' : ''))) : 'Não encontrei reajustes ou prazos confirmáveis nas despesas fixas correspondentes.';
    }
    case 'fees': {
      const fees = detectarTarifas(transactions.filter(t => t.date <= today),12).tarifas.sort((a,b) => b.totalCobradoCents-a.totalCobradoCents);
      return fees.length ? join('Anti-Tarifa · possíveis cobranças nos últimos 12 meses. Confira o extrato antes de contestar.',
        ...fees.slice(0,3).map(f => f.descricaoExemplo + ' · ' + brl(f.totalCobradoCents) + ' em ' + f.frequencia + ' mês(es).')) : 'O Anti-Tarifa não detectou cobranças recorrentes nessa janela de 12 meses.';
    }
    case 'goals': {
      const plans = (await sources.goals()).flatMap(g => {
        const p = provision(g,today);
        return p ? [{ ...p, name:g.name, deadline:g.deadline! }] : [];
      }).sort((a,b) => a.deadline.localeCompare(b.deadline));
      if (!plans.length) return 'Não há metas com prazo e valor pendente em Planejamento.';
      const total = sum(plans.map(p => p.amount));
      return join('Metas com prazo · aporte estimado de ' + brl(total) + ' neste mês. Confira se já reservou os valores.',
        ...plans.slice(0,2).map(p => p.name + ' · ' + brl(p.amount) + ' agora, prazo em ' + dateBR(p.deadline) + '.'),
        validPower(power) ? 'Se todos os aportes forem adicionais, ' + balance(power.availableCents-total) + ' em Hoje. Simulação sem lançamento.' : undefined);
    }
    case 'budget':
    case 'market': {
      const limits = withCarryOver(await sources.budgets(),transactions,{currentMonth:month,historyComplete:true});
      const rows = limits.filter(b => b.month === periodKey).map(b => {
        const spent = categorySpend(transactions,b.category,periodKey);
        return { ...b, spent, left: b.limitCents-spent };
      }).sort((a,b) => a.left-b.left);
      const forecast = (row: typeof rows[number]) => {
        if (periodKey !== month) return undefined;
        const p = budgetProjection(transactions,row.category,today,row.spent,true);
        if (!p.wins) return undefined;
        return row.category + ' · projeção de ' + brl(p.cents) + ' no fechamento. Pelo histórico, ' +
          balance(row.limitCents - p.cents) + ' no orçamento. A estimativa pelo histórico errou menos que a média diária em ' +
          p.wins + ' dos 3 meses testados.';
      };
      if (topic === 'budget') {
        if (!rows.length) return 'Sem orçamentos em ' + dateBR(periodKey) + '.';
        const focus = rows.slice(0,3);
        return join('Orçamentos de ' + dateBR(periodKey) + ' com menor margem, incluindo sobras aplicáveis.',
          ...focus.map(r => r.category + ' · ' + balance(r.left) + ' do limite de ' + brl(r.limitCents) + '.'),
          focus.map(forecast).find(Boolean));
      }
      if (periodKey !== month) return 'As listas abertas representam o mês atual. Selecione esse período para comparar com Alimentação.';
      const market = rows.find(r => fold(r.category) === fold(MARKET_BUDGET_CATEGORY));
      if (!market) return 'Ainda não há orçamento de Alimentação para este mês.';
      const m = summarizeMarketMonth({targetCents:market.limitCents,spentCents:market.spent},await sources.lists(),month);
      const estimate = forecast(market);
      return join('Alimentação · teto de ' + brl(m.targetCents) + ', gasto de ' + brl(m.spentCents) + '. Com ' + brl(m.openListsCents) +
        ' nas listas deste mês, ' + balance(m.afterListsCents) + ' no orçamento. As listas são uma previsão, não uma saída do caixa.',
        m.overdueListsCents === 0 ? undefined : 'Fora da conta: ' + brl(m.overdueListsCents) + ' em listas de meses anteriores ainda abertas.',
        m.laterListsCents === 0 ? undefined : 'Fora da conta: ' + brl(m.laterListsCents) + ' em listas dos próximos meses.',
        estimate && estimate + ' As listas não foram somadas à projeção para evitar duplicidade.');
    }
    case 'notes': {
      if (periodKey > month) return unavailable;
      const notes = await sources.notes(periodKey+'-01',periodKey === month ? today : new Date(Date.UTC(Number(periodKey.slice(0,4)), Number(periodKey.slice(5,7)),0)).toISOString().slice(0,10));
      return 'Compras · ' + notes.length + ' nota(s) guardada(s) em ' + dateBR(periodKey) + ', total de ' + brl(sum(notes)) + '. Não somei as notas ao extrato, pois podem ser os mesmos pagamentos.';
    }
    case 'shared': {
      const shares = await sources.shares();
      return 'Finanças Compartilhadas · ' + shares.length + ' cota(s) suas sem baixa, somando ' + brl(sum(shares)) + '. Confira os acertos antes de descontar qualquer valor do saldo.';
    }
    case 'investment': {
      if (!accounts) return unavailable;
      const portfolio = accounts.filter(a => a.type === 'investimento');
      if (!portfolio.length) return 'Não há contas de investimento cadastradas.';
      const values = await sources.investments();
      const series = portfolio.map(a => buildSeries(a,values.filter(v => v.date <= today),transactions));
      const result = measurePeriod(mergeSeries(series),'12m',today);
      return result ? 'Investimentos · de ' + dateBR(result.from) + ' a ' + dateBR(result.to) + ', resultado de ' + brl(result.gainCents) +
        ' após separar ' + brl(result.netFlowCents) + ' em aportes líquidos. Saldo final de ' + brl(result.endCents) + '.' : 'Faltam dois saldos em datas comparáveis para medir o rendimento dos investimentos.';
    }
    case 'audit': {
      const row = await sources.audit();
      if (!row) return 'Nenhum evento disponível na linha do tempo de auditoria.';
      const event = mapAuditTimelineRow({ ...row, id:'',label:null,origin:null });
      return event.timestamp ? 'Último registro da auditoria em ' + new Date(event.timestamp).toLocaleDateString('pt-BR') + ' · ' + event.title + '.' : unavailable;
    }
    case 'report': {
      const previous = shiftMonth(periodKey,-1);
      const totals = (key: string) => {
        const result = new Map<string,number>();
        for (const tx of transactions) {
          if (tx.isDeleted || !tx.date.startsWith(key+'-') || tx.date > today || (periodKey === month && tx.date.slice(8,10) > today.slice(8,10))) continue;
          const amount = budgetSpentCents(tx);
          if (amount) result.set(tx.category,(result.get(tx.category) ?? 0)+amount);
        }
        return result;
      };
      const now = totals(periodKey), before = totals(previous);
      if (!now.size) return 'Não encontrei gastos de consumo registrados em ' + dateBR(periodKey) + '.';
      const biggest = [...now].sort((a,b) => b[1]-a[1])[0]!;
      if (biggest[1] <= 0) return 'Sem categoria com gasto líquido positivo em ' + dateBR(periodKey) + '.';
      const increase = [...now].map(([name,v]) => ({ name, delta:v-(before.get(name) ?? 0) })).sort((a,b) => b.delta-a.delta)[0];
      return join('Consumo líquido em ' + dateBR(periodKey) + ' · ' + brl(sum([...now.values()])) + '. Maior categoria em valor líquido, ' + biggest[0] + ' (' + brl(biggest[1]) + ').',
        before.size && increase && increase.delta > 0 ? 'Maior aumento registrado em ' + increase.name + ', mais ' + brl(increase.delta) + ' em relação a ' + dateBR(previous) + (periodKey === month ? ' até o mesmo dia.' : '.') : undefined);
    }
  }
}
