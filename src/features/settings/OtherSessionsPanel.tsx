// Encerrar o acesso nos outros aparelhos sem sair deste.
import { useState } from 'react';
import { MonitorSmartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { MFA_MAX_AGE_DAYS, signOutOtherSessions } from '../../shared/api/supabase/auth';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';

export default function OtherSessionsPanel() {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    setBusy(true);
    try {
      await signOutOtherSessions();
      toast.success('Acesso encerrado nos outros aparelhos. Pode levar até uma hora para valer em todos.');
    } catch (error) {
      logSanitizedFirebaseError('auth_logout', error);
      toast.error('Não foi possível encerrar agora. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Outros aparelhos" className="mt-5">
      <div className="mb-2 flex items-center gap-3">
        <MonitorSmartphone className="h-5 w-5 text-quantum-accent" aria-hidden />
        <h3 className="text-sm font-semibold text-quantum-fg">Outros aparelhos</h3>
      </div>
      <p className="text-xs text-quantum-fgMuted">
        Perdeu um aparelho ou entrou em um computador que não é seu? Encerre o acesso em todos os outros; este continua aberto.
        Cada aparelho também pede o código do autenticador de novo depois de {MFA_MAX_AGE_DAYS} dias.
      </p>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={busy}
        className="mt-3 min-h-11 rounded-lg border border-quantum-border px-4 text-xs font-semibold text-quantum-fg transition-colors hover:bg-quantum-bgSecondary disabled:opacity-60"
      >
        {busy ? 'Encerrando…' : 'Sair dos outros aparelhos'}
      </button>
    </section>
  );
}
