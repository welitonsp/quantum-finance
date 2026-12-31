import { describe, expect, it } from 'vitest';
import { getDashboardCommitmentsCoverage } from './dashboardCommitmentsCoverage';

const ready = { loading: false, error: false, readyForEstimates: true };
const allReady = { requiresFullCount: true, debts: ready, recurring: ready, cards: ready };

describe('Cobertura dos compromissos em Hoje', () => {
  it.each([false, undefined])('H5: pausa Saúde e gastos se a lista de dívidas não foi confirmada (%s)', readyForEstimates => {
    const status = getDashboardCommitmentsCoverage({ ...allReady, debts: { ...ready, readyForEstimates } });
    expect(status).toEqual({ healthDebtStatus: 'unavailable', recurringStatus: 'ready', spendingCommitmentsStatus: 'unavailable' });
  });

  it.each([false, undefined])('pausa a estimativa de recorrências e gastos sem lista confirmada (%s)', readyForEstimates => {
    const status = getDashboardCommitmentsCoverage({ ...allReady, recurring: { ...ready, readyForEstimates } });
    expect(status).toEqual({ healthDebtStatus: 'ready', recurringStatus: 'unavailable', spendingCommitmentsStatus: 'unavailable' });
  });

  it('H5: aguarda dívidas em carregamento mesmo com cartões e recorrências prontos', () => {
    expect(getDashboardCommitmentsCoverage({ ...allReady, debts: { ...ready, loading: true } }).spendingCommitmentsStatus).toBe('loading');
  });

  it('preserva dados confirmados e diferencia carregamento e falha', () => {
    const complete = { healthDebtStatus: 'ready', recurringStatus: 'ready', spendingCommitmentsStatus: 'ready' };
    expect(getDashboardCommitmentsCoverage(allReady)).toEqual(complete);
    expect(getDashboardCommitmentsCoverage({
      ...allReady, debts: { loading: true, error: false }, recurring: { loading: true, error: false },
    })).toEqual({ healthDebtStatus: 'loading', recurringStatus: 'loading', spendingCommitmentsStatus: 'loading' });
    expect(getDashboardCommitmentsCoverage({
      ...allReady, debts: { ...ready, error: true }, recurring: { ...ready, error: true },
    })).toEqual({ healthDebtStatus: 'unavailable', recurringStatus: 'unavailable', spendingCommitmentsStatus: 'unavailable' });
    expect(getDashboardCommitmentsCoverage({ ...allReady, cards: { loading: false, readyForEstimates: false } }))
      .toEqual({ ...complete, spendingCommitmentsStatus: 'unavailable' });
  });

  it('mantém Firebase compatível quando os listeners não retornam um contador', () => {
    const legacy = { loading: false, error: false };
    expect(getDashboardCommitmentsCoverage({ ...allReady, requiresFullCount: false, debts: legacy, recurring: legacy }))
      .toEqual({ healthDebtStatus: 'ready', recurringStatus: 'ready', spendingCommitmentsStatus: 'ready' });
  });
});
