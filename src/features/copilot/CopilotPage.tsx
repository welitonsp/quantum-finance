import { ArrowUpRight, BrainCircuit, Cpu, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useNavigation } from '../../contexts/NavigationContext';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { contracts } from '../planning/preventionEngine';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { useInsightsEngine, type InsightsResult } from '../../hooks/useInsightsEngine';
import { CopilotInsightCard, EmptyState, LoadingPage, type CopilotInsightData } from '../../shared/components/ui';
import { formatBRL } from '../../shared/types/money';
import { formatNumber, formatPercent } from '../../utils/formatters';

type Insight = Omit<CopilotInsightData, 'action'> & { id: string; reviewPlanning?: boolean };

const agents = [
  { id: 'quantum', icon: Cpu, label: 'Quantum AI', desc: 'Solicite um relatório financeiro com o Gemini.' },
  { id: 'anti-tarifa', icon: ShieldAlert, label: 'Agente Anti-Tarifa', desc: 'Investigue possíveis tarifas e cobranças recorrentes.' },
] as const;

const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const focusRing = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quantum-accent';

function makeInsights({ trend, anomalies, suggestions }: InsightsResult, isCurrentPeriod: boolean): Insight[] {
  const items: Insight[] = [];
  if (trend) {
    const spending = trend.type === 'spending_up' || trend.type === 'spending_down';
    const direction = trend.ratio > 0 ? 'acima' : 'abaixo';
    const reviewPlanning = suggestions.some(s => s.priority === 'high');
    items.push({
      id: 'trend',
      type: reviewPlanning ? 'acao' : 'insight',
      confidence: Math.abs(trend.ratio) > 0.3 ? 'alta' : 'media',
      dataSources: [isCurrentPeriod
        ? 'Lançamentos carregados até hoje e até o mesmo dia do mês anterior'
        : 'Lançamentos carregados do mês selecionado e do mês anterior'],
      title: spending ? 'Variação nos gastos' : 'Variação nas receitas',
      description: `No período selecionado: ${formatBRL(trend.currentCents)}. ${isCurrentPeriod ? "No mesmo intervalo do mês anterior" : "No mês anterior"}: ${formatBRL(trend.previousCents)}. Variação de ${formatPercent(Math.abs(trend.ratio) * 100, 0)} ${direction} do período anterior.`,
      reviewPlanning,
    });
  }

  for (const anomaly of anomalies) {
    items.push({
      id: `anomaly-${anomaly.transactionId}`,
      type: 'recomendacao',
      confidence: 'media',
      dataSources: ['Despesas carregadas nesta categoria no mês analisado'],
      title: `Gasto atípico em ${anomaly.category}`,
      description: `“${anomaly.description || 'Despesa sem descrição'}” (${formatBRL(anomaly.valueCents)}) equivale a ${formatNumber(anomaly.multiplier, 1)} vezes a média da categoria no mês. Confira se o lançamento era esperado.`,
    });
  }

  for (const suggestion of suggestions.filter(s => s.id.startsWith('top_category_'))) {
    items.push({
      id: suggestion.id,
      type: 'recomendacao',
      confidence: 'media',
      dataSources: ['Despesas por categoria entre os lançamentos carregados do mês'],
      title: 'Concentração de despesas',
      description: suggestion.message,
    });
  }
  return items;
}

interface LocalData {
  transactions: Transaction[];
  loading: boolean;
  error: Error | null;
  hasMore: boolean;
  filtered: boolean;
}

function LocalInsights({ transactions, loading, error, hasMore, filtered }: LocalData) {
  const { setCurrentPage, currentMonth, currentYear } = useNavigation();
  const now = new Date();
  const period = new Date(currentYear, currentMonth - 1, 1);
  const isCurrentPeriod = currentYear === now.getFullYear() && currentMonth === now.getMonth() + 1;
  const result = useInsightsEngine(transactions, currentYear, currentMonth);
  if (loading) return <LoadingPage label="Carregando análises locais..." />;
  if (error) return <p role="status" className="text-sm text-quantum-fgMuted">Não foi possível carregar os lançamentos para a análise local.</p>;

  const insights = makeInsights(result, isCurrentPeriod);
  return (
    <>
      <p className="text-sm text-quantum-fgMuted">
        Período: {monthFormatter.format(period)}. A análise considera os lançamentos já carregados.
      </p>
      {filtered && (
        <p className="text-sm text-quantum-fgMuted">A busca ou o filtro de Movimentações limita os lançamentos analisados.</p>
      )}
      {hasMore && (
        <p className="text-sm text-quantum-fgMuted">Há lançamentos não carregados. Os resultados podem estar incompletos.</p>
      )}
      {insights.length === 0 ? (
        <EmptyState
          icon={BrainCircuit}
          title="Nenhum destaque neste período"
          description="Com os lançamentos disponíveis, não há variações ou padrões relevantes para destacar."
        />
      ) : (
        <ul className="grid gap-3">
          {insights.map(({ id, reviewPlanning, ...item }) => (
            <li key={id} className="min-w-0">
              <CopilotInsightCard
                {...item}
                {...(reviewPlanning ? { action: { label: 'Revisar no Planejamento', onConfirm: () => setCurrentPage('planning') } } : {})}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A tela abre pela principal descoberta do mês; o detalhe com valores está no cartão abaixo. */
function LeadFinding({ transactions, loading, error }: LocalData) {
  const { currentMonth, currentYear } = useNavigation();
  const now = new Date();
  const isCurrent = currentYear === now.getFullYear() && currentMonth === now.getMonth() + 1;
  const { trend, anomalies } = useInsightsEngine(transactions, currentYear, currentMonth);
  if (loading || error) return null;
  const spending = trend?.type === 'spending_up' || trend?.type === 'spending_down';
  const text = trend
    ? `${isCurrent ? 'Até hoje, você' : 'Você'} ${spending ? 'gastou' : 'recebeu'} ${formatPercent(Math.abs(trend.ratio) * 100, 0)} ${trend.ratio > 0 ? 'a mais' : 'a menos'} que ${isCurrent ? 'no mesmo período do mês passado' : 'no mês anterior'}.`
    : anomalies[0] ? `Há um gasto fora do padrão em ${anomalies[0].category}.` : null;
  return text && <p className="mt-3 max-w-2xl text-lg font-semibold text-quantum-fg">{text}</p>;
}

export default function CopilotPage({ reviewTasks = [], localData, aiGranted, aiLoading, onOpenChat }: {
  reviewTasks?: RecurringTask[];
  localData: LocalData;
  aiGranted: boolean;
  aiLoading: boolean;
  onOpenChat: (trigger: HTMLButtonElement) => void;
}) {
  const { setCurrentPage } = useNavigation();
  const { isPrivacyMode } = usePrivacy();
  const today = todayLocalISO();
  const review = !isPrivacyMode && reviewTasks.length && !localData.hasMore && !localData.loading && !localData.filtered && !localData.error
    ? contracts(reviewTasks, localData.transactions, today).find(row => row.rise || (row.task.endDate && Date.parse(row.task.endDate) - Date.parse(today) <= 30 * 86400000))
    : undefined;

  return (
    <div className="space-y-8 pb-6">
      <header className="rounded-3xl border border-quantum-border bg-quantum-card px-4 py-6 sm:px-8 sm:py-8">
        <span className="inline-flex items-center gap-2 text-sm font-semibold text-quantum-fg">
          <BrainCircuit aria-hidden="true" className="h-5 w-5" /> Copiloto financeiro
        </span>
        <h1 className="mt-2 text-2xl font-semibold text-quantum-fg sm:text-4xl">Quantum Intelligence</h1>
        <LeadFinding {...localData} />
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-quantum-fgMuted">
          Esta tela analisa no seu aparelho. O Quantum AI fica em outra aba porque envia dados ao provedor e pede a sua autorização.
        </p>
        {isPrivacyMode ? (
          <p className="mt-4 text-sm text-quantum-fgMuted">Assistente indisponível com os valores escondidos.</p>
        ) : (
          <button
            type="button"
            onClick={event => onOpenChat(event.currentTarget)}
            aria-haspopup="dialog"
            className={`btn-quantum-primary mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 sm:w-auto ${focusRing}`}
          >
            <BrainCircuit aria-hidden="true" className="h-4 w-4 shrink-0" /> Abrir assistente Quantum AI
          </button>
        )}
      </header>

      <section aria-labelledby="local-insights-heading" className="space-y-3">
        <h2 id="local-insights-heading" className="text-lg font-semibold text-quantum-fg">Análises locais</h2>
        <p className="flex items-start gap-2 text-sm text-quantum-fgMuted">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          Calculadas no dispositivo, sem enviar dados ao provedor de IA.
        </p>
        {review && <button type="button" onClick={() => setCurrentPage('planning')}
          className="block w-full break-words rounded-xl border border-quantum-border p-4 text-left text-sm">
          <strong>{review.task.description}</strong> · {review.rise
            ? 'Possível aumento de ' + formatBRL(review.rise.now - review.rise.before) + ' entre cobranças mensais.'
            : 'Vigência termina nos próximos 30 dias.'}
          <span className="block text-quantum-accent">Conferir contrato no Planejamento</span>
        </button>}
        <LocalInsights {...localData} />
      </section>

      <section aria-labelledby="agents-heading" className="space-y-3">
        <h2 id="agents-heading" className="text-lg font-semibold text-quantum-fg">Ferramentas de IA</h2>
        <p className="text-sm text-quantum-fgMuted">
          {aiLoading ? 'Verificando o consentimento de IA…'
            : aiGranted ? 'Consentimento ativo. Qualquer alteração financeira exige sua confirmação.'
            : 'Consentimento desativado. Os recursos externos de IA exigem sua autorização.'}
        </p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {agents.map(({ id, icon: Icon, label, desc }) => (
            <li key={id} className="min-w-0">
              <button
                type="button"
                onClick={() => setCurrentPage(id)}
                aria-label={`Ir para ${label}`}
                className={`flex h-full min-h-16 w-full items-start gap-3 rounded-2xl border border-quantum-border bg-quantum-card/60 p-4 text-left hover:border-quantum-accent/60 ${focusRing}`}
              >
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-quantum-fg" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-quantum-fg">{label}</span>
                  <span className="mt-1 block text-sm text-quantum-fgMuted">{desc}</span>
                </span>
                <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
