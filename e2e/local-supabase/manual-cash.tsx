import { createRoot } from 'react-dom/client';
import AccountsManager from '../../src/features/transactions/AccountsManager';
import { getSupabase } from '../../src/shared/api/supabase/client';
import { TEST_MANUAL_CASH } from '../../src/shared/config/manualCashReview';
import '../../src/index.css';

if (!TEST_MANUAL_CASH || !['localhost', '127.0.0.1'].includes(location.hostname)) {
  throw new Error('Esta página só aceita homologação local da conferência de caixa.');
}

const root = createRoot(document.getElementById('root')!);

Object.assign(window, {
  async signInSyntheticCashUser(credentials: { email: string; password: string }) {
    const { data, error } = await getSupabase().auth.signInWithPassword(credentials);
    if (error || !data.user) throw new Error('Falha no login local do usuário fictício.');
    root.render(<AccountsManager uid={data.user.id} />);
  },
});
