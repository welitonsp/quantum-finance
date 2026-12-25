import { describe, expect, it } from 'vitest';
import {
  budgetCoverageNoticeFor, cashForecastNoticeFor, challengeCoverageNoticeFor, copilotCoverageNoticeFor, dailyBriefingNoticeFor,
  healthCoverageNoticeFor, spendingPowerNoticeFor, weeklyHistoryNoticeFor, weeklyRecurringNoticeFor, type HistoryCoverage,
} from './dashboardNotices';

const spending = { balanceReady: true, commitments: 'ready', balanceIsCash: true, invoiceUnconfirmed: false, onlyReserve: false } as const;
const health = { balanceReady: true, monthlyTotalsConfirmed: true, debts: 'ready', commitments: 'ready', invoiceUnconfirmed: false } as const;

describe('avisos de cobertura da tela Hoje', () => {
  it.each<HistoryCoverage>(['loading', 'partial', 'filtered', 'unavailable'])('com histórico %s nenhum cartão fica sem explicação', coverage => {
    for (const notice of [
      cashForecastNoticeFor(coverage, { hasRows: true, balanceReady: true }), dailyBriefingNoticeFor(coverage), budgetCoverageNoticeFor(coverage),
      spendingPowerNoticeFor(coverage, spending), healthCoverageNoticeFor(coverage, health), challengeCoverageNoticeFor(coverage),
      copilotCoverageNoticeFor(coverage, { balanceReady: true, recurring: 'ready' }), weeklyHistoryNoticeFor(coverage),
    ]) expect(notice).toBeTruthy();
  });

  it('com tudo confirmado os cartões aparecem', () => {
    expect(cashForecastNoticeFor('complete', { hasRows: true, balanceReady: true })).toBeNull();
    expect(dailyBriefingNoticeFor('complete')).toBeNull();
    expect(budgetCoverageNoticeFor('complete')).toBeNull();
    expect(spendingPowerNoticeFor('complete', spending)).toBeNull();
    expect(healthCoverageNoticeFor('complete', health)).toBeNull();
    expect(copilotCoverageNoticeFor('complete', { balanceReady: true, recurring: 'ready' })).toBe('');
    expect(weeklyHistoryNoticeFor('complete')).toBeUndefined();
    expect(weeklyRecurringNoticeFor('ready')).toBeUndefined();
  });

  it('com o histórico completo, diz qual outra fonte falta', () => {
    expect(cashForecastNoticeFor('complete', { hasRows: false, balanceReady: true })).toContain('Sem lançamentos');
    expect(cashForecastNoticeFor('complete', { hasRows: true, balanceReady: false })).toContain('saldo de referência');
    expect(spendingPowerNoticeFor('complete', { ...spending, balanceReady: false })).toContain('saldo atual');
    expect(spendingPowerNoticeFor('complete', { ...spending, commitments: 'unavailable' })).toContain('despesas fixas');
    expect(spendingPowerNoticeFor('complete', { ...spending, invoiceUnconfirmed: true })).toContain('pagamento da fatura');
    expect(spendingPowerNoticeFor('complete', { ...spending, onlyReserve: true })).toContain('conta corrente');
    expect(healthCoverageNoticeFor('complete', { ...health, monthlyTotalsConfirmed: false })).toContain('totais do mês');
    expect(healthCoverageNoticeFor('complete', { ...health, debts: 'unavailable' })).toContain('dívidas');
    expect(healthCoverageNoticeFor('complete', { ...health, commitments: 'loading' })).toContain('compromissos');
    expect(healthCoverageNoticeFor('complete', { ...health, invoiceUnconfirmed: true })).toContain('fatura');
    expect(copilotCoverageNoticeFor('complete', { balanceReady: false, recurring: 'unavailable' })).toMatch(/caixa indisponível.*Recorrências indisponíveis/);
    expect(weeklyRecurringNoticeFor('unavailable')).toContain('Estimativa pausada');
  });

  it('fatura sem data confirmada e reserva só travam a estimativa quando o saldo é de caixa', () => {
    expect(spendingPowerNoticeFor('complete', { ...spending, balanceIsCash: false, invoiceUnconfirmed: true, onlyReserve: true })).toBeNull();
  });
});
