import type { Bill } from '../bills/bills';
import type { CommitmentsIssue } from '../../hooks/useSpendingPower';
import type { Debt } from '../../hooks/useDebts';
import type { Account, CreditCardWithMetrics, RecurringTask, Transaction } from '../../shared/types/transaction';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { contracts } from '../planning/preventionEngine';
import { buildNonMonthly } from '../planning/nonMonthly/nonMonthly';

export interface DecisionContext {
  scenario?: import('./scenario').Scenario | null;
  today: string;
  transactions: Transaction[];
  accounts: Account[] | null;
  tasks: RecurringTask[] | null;
  cards: CreditCardWithMetrics[] | null;
  debts: Debt[] | null;
  /** Leitura compartilhada do painel; null = sem confirmação. Omitida apenas em chamadores legados. */
  bills?: readonly Bill[] | null;
  /** Motivo da pausa no Hoje, mesmo quando a margem numérica não é enviada ao chat. */
  commitmentsIssue?: CommitmentsIssue | undefined;
  assetsCents: Centavos | null;
  invoices: Centavos | null;
  /** Faturas a pagar mais as parcelas das próximas (passivo do patrimônio). */
  cardOwed?: Centavos | null;
  cash: Centavos | null;
}

export const dateBR = (date: string) => date.split('-').reverse().join('/');
export const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const unavailable = 'Não consegui confirmar todos os dados necessários. A estimativa ficou suspensa para evitar um total incompleto.';

export interface Decision {
  title: string;
  detail: string;
  destination: 'planning' | 'recurring';
}

/** Mesmo critério para Hoje, Copiloto e conversa. Um único aviso e nenhuma baixa no caixa. */
export function priority(tasks: RecurringTask[], transactions: Transaction[], today: string): Decision | null {
  const rows = contracts(tasks, transactions, today);
  const rise = rows.filter(r => r.rise).sort((a,b) => (b.rise?.annual ?? 0) - (a.rise?.annual ?? 0))[0];
  if (rise?.rise) {
    const { before, now, annual } = rise.rise;
    return {
      title: 'Possível reajuste em ' + rise.task.description,
      detail: 'De ' + formatBRL(before) + ' para ' + formatBRL(now) + ' em meses consecutivos. Se persistir por 12 meses, são mais ' + formatBRL(annual) + '. Confira a cobrança.',
      destination: 'recurring',
    };
  }
  const end = rows.find(r => r.task.endDate && Date.parse(r.task.endDate) - Date.parse(today) <= 30 * 86400000)?.task;
  if (end?.endDate) return {
    title: 'Revisar ' + end.description, detail: 'A vigência termina em ' + dateBR(end.endDate) + '. Confira as condições de renovação.',
    destination: 'recurring',
  };
  const plan = buildNonMonthly(transactions, today);
  const peak = plan?.upcoming.find(m => m.month > today.slice(0, 7));
  if (!plan || !peak) return null;
  return {
    title: 'Gasto de época em ' + dateBR(peak.month),
    detail: peak.categories.slice(0, 2).join(' e ') + ' · em ' + dateBR(peak.basedOn) + ' foram ' + formatBRL(peak.extraCents) +
      ' acima do habitual. Confira se vai se repetir antes de reservar.',
    destination: 'planning',
  };
}

// Consultas de leitura. Comandos de escrita continuam exclusivos do fluxo de confirmação.
const topics = [
  ['scenario', /\b(?:como (?:isso|essa simulacao|esse cenario) (?:afeta|impacta) (?:o |meu |o meu )?(?:saldo|orcamento|caixa)|impacto (?:dessa simulacao|desse cenario)|essa simulacao cabe no meu orcamento)\b/],
  ['payday', /\b(?:antes (?:do |de receber (?:o )?)(?:proximo )?salario|ate (?:o |receber (?:o )?)(?:proximo )?salario)\b/],
  ['purchase', /^(?:(?:eu )?(?:posso (?:comprar|gastar|pagar)|consigo (?:comprar|pagar)|da (?:para|pra) comprar)|simul(?:e|ar) (?:uma )?compra|se eu (?:comprar|gastar)|cabe no (?:meu )?orcamento)\b/],
  ['overview', /^(?:o que (?:eu )?(?:preciso|devo) (?:revisar|priorizar|conferir)|resumo financeiro|como estao minhas financas|qual (?:a |minha )?prioridade)\b/],
  ['shared', /\b(?:despesas compartilhadas|financas compartilhadas|minhas cotas|devo nos grupos)\b/],
  ['market', /\b(?:lista de compras|orcamento (?:de|do) (?:mercado|supermercado)|posso gastar (?:no|em) (?:mercado|supermercado))\b/],
  ['notes', /\b(?:notas? fisca(?:l|is)|nfce|nfc-e)\b/],
  ['goals', /\b(?:minhas metas|metas de poupanca|reservar para (?:as |minhas )?metas)\b/],
  ['budget', /\b(?:meus orcamentos|limites por categoria|meu orcamento|orcamento do mes)\b/],
  ['season', /\b(?:provisoes|gastos (?:de epoca|sazonais)|despesas sazonais|reservar por mes)\b/],
  ['fees', /\b(?:tarifas? bancarias?|anti-tarifa|tarifas recorrentes)\b/],
  ['contracts', /\b(?:contratos|reajustes?|renovacoes|assinaturas|seguros)\b/],
  ['business', /\b(?:mei|beneficios recebidos)\b/],
  ['investment', /\b(?:meus investimentos|renderam (?:as )?aplicacoes|rendimento da carteira)\b/],
  ['worth', /\b(?:meu patrimonio|patrimonio liquido|quanto tenho em bens)\b/],
  ['calendar', /\b(?:contas a pagar|meus vencimentos|quanto (?:ja )?devo(?=\s*[?!.]*$)|contas (?:vencidas|atrasadas)|proximos vencimentos|compromissos do mes)\b/],
  ['debt', /\b(?:minhas dividas|saldo devedor|dividas ativas)\b/],
  ['cards', /\b(?:minhas faturas|meus cartoes|faturas abertas)\b/],
  ['forecast', /\b(?:vai faltar dinheiro|vou ficar no vermelho|projecao (?:de|do) (?:caixa|saldo)|fluxo de caixa|gemeo financeiro)\b/],
  ['audit', /\b(?:ultima alteracao|historico de alteracoes|linha do tempo de auditoria)\b/],
  ['report', /\b(?:quanto gastei no mes|maiores gastos|relatorio de gastos|por que meus gastos aumentaram|onde posso economizar)\b/],
] as const;
export type Topic = typeof topics[number][0];
export function detectTopic(text: string): Topic | null {
  const q = fold(text);
  if (/\b(?:registre|lance|transfira|exclua|cadastre|pague|adicione|crie|altere|salve)\b/.test(q)) return null;
  if (/^(?:quanto )?posso gastar (?:no|em) (?:mercado|supermercado)\b/.test(q)) return 'market';
  if (/^posso gastar/.test(q) && !/\d/.test(q) && !q.includes('salario')) return null;
  if (/^quanto posso gastar/.test(q) && /\d/.test(q)) return 'purchase';
  return topics.find(([, pattern]) => pattern.test(q))?.[0] ?? null;
}
