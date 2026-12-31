type SourceStatus = 'loading' | 'unavailable' | 'ready';

interface SourceState {
  loading: boolean;
  error: boolean;
  readyForEstimates?: boolean | undefined;
}

interface DashboardCommitmentsInput {
  requiresFullCount: boolean;
  debts: SourceState;
  recurring: SourceState;
  cards: { loading: boolean; readyForEstimates: boolean };
}

interface DashboardCommitmentsCoverage {
  healthDebtStatus: SourceStatus;
  recurringStatus: SourceStatus;
  spendingCommitmentsStatus: SourceStatus;
}

export function getDashboardCommitmentsCoverage({
  requiresFullCount, debts, recurring, cards,
}: DashboardCommitmentsInput): DashboardCommitmentsCoverage {
  // Uma resposta sem erro pode estar truncada no Supabase. O Firebase
  // legado não tem esse contador e segue o estado dos listeners.
  const status = (source: SourceState): SourceStatus =>
    source.loading ? 'loading'
      : source.error || (requiresFullCount && source.readyForEstimates !== true) ? 'unavailable'
        : 'ready';
  const recurringStatus = status(recurring);
  const healthDebtStatus = status(debts);
  return {
    healthDebtStatus,
    recurringStatus,
    spendingCommitmentsStatus: cards.loading || recurringStatus === 'loading' || healthDebtStatus === 'loading' ? 'loading'
      : !cards.readyForEstimates || recurringStatus === 'unavailable' || healthDebtStatus === 'unavailable' ? 'unavailable' : 'ready',
  };
}
