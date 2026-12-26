/**
 * Avisos de cobertura da tela Hoje. Cada cartão só mostra número quando as fontes
 * dele estão completas; caso contrário, estas funções dizem o que falta.
 * Devolvem nulo (ou vazio) quando o cartão pode aparecer.
 */
export type HistoryCoverage = 'loading' | 'partial' | 'filtered' | 'unavailable' | 'complete';
export type SourceStatus = 'loading' | 'unavailable' | 'ready';

/** Projeção de caixa (aba Projeções). */
export function cashForecastNoticeFor(coverage: HistoryCoverage, { hasRows, balanceReady }: { hasRows: boolean; balanceReady: boolean }): string | null {
  return coverage === 'loading' ? 'Carregando histórico para a projeção de caixa…'
    : coverage === 'filtered' ? 'Projeção de caixa pausada. Remova os filtros em Movimentações.'
    : coverage === 'partial' ? 'Projeção de caixa pausada. Ainda faltam lançamentos no histórico.'
    : coverage === 'unavailable' ? 'Projeção de caixa indisponível. O histórico não pôde ser carregado.'
    : !hasRows ? 'Sem lançamentos para estimar o fluxo de caixa.'
    : !balanceReady ? 'Projeção de caixa pausada. Não foi possível confirmar o saldo de referência.'
    : null;
}

/** Briefing de Hoje (aba Metas). */
export function dailyBriefingNoticeFor(coverage: HistoryCoverage): string | null {
  return coverage === 'loading' ? 'Carregando histórico para o Briefing de Hoje…'
    : coverage === 'filtered' ? 'Briefing de Hoje pausado. Remova os filtros em Movimentações.'
    : coverage === 'partial' ? 'Briefing de Hoje pausado. Ainda faltam lançamentos no histórico.'
    : coverage === 'unavailable' ? 'Briefing de Hoje indisponível. O histórico não pôde ser carregado.'
    : null;
}

/** Orçamentos do mês e alertas de orçamento. */
export function budgetCoverageNoticeFor(coverage: HistoryCoverage): string | null {
  return coverage === 'loading' ? 'Carregando lançamentos para conferir os orçamentos…'
    : coverage === 'filtered' ? 'Orçamentos pausados. Remova os filtros em Movimentações.'
    : coverage === 'partial' ? 'Orçamentos pausados. Ainda faltam lançamentos no histórico.'
    : coverage === 'unavailable' ? 'Orçamentos indisponíveis. O histórico não pôde ser carregado.'
    : null;
}

/** «Posso gastar hoje?». */
export function spendingPowerNoticeFor(coverage: HistoryCoverage, {
  balanceReady, commitments, balanceIsCash, invoiceUnconfirmed, onlyReserve,
}: {
  balanceReady: boolean;
  commitments: SourceStatus;
  balanceIsCash: boolean;
  invoiceUnconfirmed: boolean;
  onlyReserve: boolean;
}): string | null {
  return coverage === 'loading' ? 'Carregando lançamentos para calcular a estimativa…'
    : coverage === 'partial' ? 'Ainda faltam lançamentos para calcular a estimativa.'
    : coverage === 'filtered' ? 'Remova os filtros em Movimentações para calcular a estimativa.'
    : coverage === 'unavailable' ? 'O histórico não pôde ser carregado.'
    : !balanceReady ? 'Não foi possível confirmar o saldo atual.'
    : commitments === 'loading' ? 'Carregando faturas e despesas fixas…'
    : commitments === 'unavailable' ? 'Não foi possível conferir faturas ou despesas fixas.'
    : balanceIsCash && invoiceUnconfirmed ? 'Confira a data de pagamento da fatura para calcular quanto você pode gastar.'
    : balanceIsCash && onlyReserve ? 'Cadastre sua conta corrente em Contas. Poupança e investimentos não entram neste cálculo.'
    : null;
}

/** Saúde Financeira (score e patrimônio). */
export function healthCoverageNoticeFor(coverage: HistoryCoverage, {
  balanceReady, monthlyTotalsConfirmed, debts, commitments, invoiceUnconfirmed,
}: {
  balanceReady: boolean;
  monthlyTotalsConfirmed: boolean;
  debts: SourceStatus;
  commitments: SourceStatus;
  invoiceUnconfirmed: boolean;
}): string | null {
  return coverage === 'loading' ? 'Carregando histórico para a Saúde Financeira…'
    : coverage === 'filtered' ? 'Saúde Financeira pausada. Remova os filtros em Movimentações.'
    : coverage === 'partial' ? 'Saúde Financeira pausada. Ainda faltam lançamentos no histórico.'
    : coverage === 'unavailable' ? 'Saúde Financeira indisponível. O histórico não pôde ser carregado.'
    : !balanceReady ? 'Saúde Financeira pausada. O saldo atual não foi confirmado.'
    : !monthlyTotalsConfirmed ? 'Saúde Financeira pausada. Os totais do mês não foram confirmados.'
    : debts === 'loading' ? 'Carregando dívidas para a Saúde Financeira…'
    : debts === 'unavailable' ? 'Saúde Financeira pausada. As dívidas estão indisponíveis.'
    : commitments === 'loading' ? 'Carregando compromissos para a Saúde Financeira…'
    : commitments === 'unavailable' ? 'Saúde Financeira pausada. Os compromissos estão indisponíveis.'
    : invoiceUnconfirmed ? 'Saúde Financeira pausada. Confira a data de pagamento da fatura.'
    : null;
}

/** Quantum Copilot: junta tudo o que ficou de fora da avaliação. */
export function copilotCoverageNoticeFor(coverage: HistoryCoverage, { balanceReady, recurring }: { balanceReady: boolean; recurring: SourceStatus }): string {
  return [
    coverage === 'loading' ? 'Carregando histórico.'
      : coverage === 'partial' ? 'Histórico incompleto: avaliações de gastos pausadas.'
      : coverage === 'filtered' ? 'Histórico filtrado: avaliações de gastos pausadas.'
      : coverage === 'unavailable' ? 'Histórico indisponível: avaliações de gastos pausadas.'
      : '',
    coverage === 'complete' && !balanceReady ? 'Saldo atual não confirmado: ritmo de uso do caixa indisponível.' : '',
    recurring === 'loading' ? 'Carregando recorrências.'
      : recurring === 'unavailable' ? 'Recorrências indisponíveis: assinaturas não avaliadas.'
      : '',
  ].filter(Boolean).join(' ');
}

/** Desafio de Economia; só aparece com o histórico incompleto. */
export function challengeCoverageNoticeFor(coverage: HistoryCoverage): string {
  return coverage === 'loading' ? 'Carregando histórico para o Desafio de Economia…'
    : coverage === 'filtered' ? 'Desafio de Economia pausado. Remova os filtros em Movimentações.'
    : coverage === 'partial' ? 'Desafio de Economia pausado. Ainda faltam lançamentos no histórico.'
    : 'Desafio de Economia indisponível. Não foi possível carregar o histórico.';
}

/** Fluxo semanal: parte do histórico. */
export function weeklyHistoryNoticeFor(coverage: HistoryCoverage): string | undefined {
  return coverage === 'loading' ? 'Carregando histórico semanal…'
    : coverage === 'filtered' ? 'Remova os filtros em Movimentações para ver o fluxo semanal.'
    : coverage === 'partial' ? 'Ainda faltam lançamentos. Histórico semanal e estimativa pausados.'
    : coverage === 'unavailable' ? 'Não foi possível carregar o histórico semanal.'
    : undefined;
}

/** Fluxo semanal: parte da estimativa. */
export function weeklyRecurringNoticeFor(recurring: SourceStatus): string | undefined {
  return recurring === 'loading' ? 'Carregando recorrências para a estimativa…'
    : recurring === 'unavailable' ? 'Estimativa pausada. Não foi possível carregar as recorrências.'
    : undefined;
}
