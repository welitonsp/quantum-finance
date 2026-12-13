import { createRoot } from 'react-dom/client';
import AccountsManager from '../../src/features/transactions/AccountsManager';
import { getAccountsLiabilitiesCoverage } from '../../src/features/transactions/accountsNetWorth';
import { useCreditCards } from '../../src/hooks/useCreditCards';
import { useDebts } from '../../src/hooks/useDebts';
import { getSupabase } from '../../src/shared/api/supabase/client';
import { TEST_MANUAL_CASH } from '../../src/shared/config/manualCashReview';
import '../../src/index.css';

if (!TEST_MANUAL_CASH || !['localhost', '127.0.0.1'].includes(location.hostname)) {
  throw new Error('Esta página só aceita homologação local da conferência de caixa.');
}

function SyntheticAccounts({ uid }: { uid: string }) {
  const cards = useCreditCards(uid);
  const debts = useDebts(uid);
  const coverage = getAccountsLiabilitiesCoverage({
    cardsLoading: cards.loading,
    cardsReady: cards.readyForEstimates,
    debtsLoading: debts.loading,
    debtsReady: debts.error === null && debts.readyForEstimates === true,
    hasCards: cards.cards.length > 0,
    // Este cenário não fornece histórico de faturas. Zero só é confiável com cartões confirmados e vazios.
    historyCoverage: 'unavailable',
  });

  const debtsRemainingCents = debts.debts.reduce(
    (sum, debt) => sum + (debt.active ? Math.max(0, debt.remainingCents) : 0),
    0,
  );
  return <AccountsManager uid={uid} liabilitiesCoverage={coverage}
    cardInvoiceCents={cards.totalFaturaCents} debtsRemainingCents={debtsRemainingCents} />;
}

const root = createRoot(document.getElementById('root')!);

Object.assign(window, {
  async signInSyntheticCashUser(tokens: { access_token: string; refresh_token: string }) {
    const { data, error } = await getSupabase().auth.setSession(tokens);
    if (error || !data.user) throw new Error('Falha no login local do usuário fictício.');
    root.render(<SyntheticAccounts uid={data.user.id} />);
  },
});
