import { useEffect, useId, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  accountHasTotp,
  deleteAllTransactionsWithPassword,
  DeleteAllTransactionsError,
  type DeleteAllErrorCode,
} from '../../shared/services/supabase/deleteAllTransactionsSupabase';
import { exportAllUserDataSupabase } from '../../shared/services/supabase/dataPrivacySupabase';

const ERROR_MESSAGES: Record<DeleteAllErrorCode, string> = {
  NO_PASSWORD_LOGIN:     'Sua conta não tem e-mail e senha. Crie uma senha para usar esta opção.',
  WRONG_PASSWORD:        'Senha incorreta. Nada foi excluído.',
  TOTP_REQUIRED:         'Digite o código de 6 dígitos do autenticador.',
  WRONG_TOTP:            'Código do autenticador inválido. Nada foi excluído.',
  REQUIRES_RECENT_LOGIN: 'Não foi possível confirmar sua identidade agora. Tente de novo.',
  DELETE_FAILED:         'Não foi possível excluir os lançamentos. Nada foi alterado.',
};

interface Props {
  uid: string;
}

/**
 * Exclui todos os lançamentos de uma vez. Exige a senha da conta (e o código
 * do autenticador, se houver), baixa uma cópia dos dados e só então apaga.
 */
export default function DeleteAllTransactionsSection({ uid }: Props) {
  const [open,       setOpen]       = useState(false);
  const [password,   setPassword]   = useState('');
  const [totpCode,   setTotpCode]   = useState('');
  const [needsTotp,  setNeedsTotp]  = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const passwordId = useId();
  const totpId     = useId();

  useEffect(() => {
    if (!open) return;
    let active = true;
    void accountHasTotp().then(has => { if (active) setNeedsTotp(has); });
    return () => { active = false; };
  }, [open]);

  const reset = () => {
    setOpen(false);
    setPassword('');
    setTotpCode('');
    setError(null);
  };

  // Escape cancela este passo sem fechar o modal de Configurações.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      if (!isDeleting) reset();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, isDeleting]);

  const canSubmit = password.length > 0 && (!needsTotp || totpCode.trim().length > 0) && !isDeleting;

  const handleConfirm = async () => {
    if (!canSubmit) return;
    setIsDeleting(true);
    setError(null);
    try {
      const count = await deleteAllTransactionsWithPassword(password, totpCode, () => exportAllUserDataSupabase(uid));
      toast.success(`${count} lançamento(s) excluído(s). Uma cópia foi baixada antes.`);
      reset();
    } catch (err) {
      const code = err instanceof DeleteAllTransactionsError ? err.code : 'DELETE_FAILED';
      setError(ERROR_MESSAGES[code]);
      setPassword('');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-red-900/40 pt-4">
      <h3 className="text-sm font-semibold text-red-300">Excluir todos os lançamentos</h3>
      <p className="text-sm text-quantum-fgMuted">
        Apaga de uma vez todas as movimentações (manuais e importadas) e o histórico delas, para começar do zero
        ou reimportar o extrato. Contas, cartões, orçamentos, metas e categorias continuam. Não dá para desfazer:
        antes de apagar, o app baixa uma cópia dos seus dados.
      </p>

      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-700 hover:bg-red-900/40 text-red-400 text-sm font-medium transition-colors"
        >
          <Trash2 className="w-4 h-4" />
          Excluir todos os lançamentos
        </button>
      )}

      {open && (
        <form
          className="space-y-3"
          onSubmit={e => { e.preventDefault(); void handleConfirm(); }}
        >
          <div className="space-y-1">
            <label htmlFor={passwordId} className="block text-sm text-red-300">Digite sua senha para confirmar</label>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              disabled={isDeleting}
              className="w-full sm:w-72 px-3 py-2 rounded-xl bg-quantum-bgSecondary border border-quantum-border text-quantum-fg text-sm focus:outline-none focus:ring-1 focus:ring-red-600 disabled:opacity-60"
            />
          </div>
          {needsTotp && (
            <div className="space-y-1">
              <label htmlFor={totpId} className="block text-sm text-red-300">Código do autenticador</label>
              <input
                id={totpId}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={totpCode}
                onChange={e => setTotpCode(e.target.value)}
                disabled={isDeleting}
                className="w-full sm:w-40 px-3 py-2 rounded-xl bg-quantum-bgSecondary border border-quantum-border text-quantum-fg text-sm font-mono focus:outline-none focus:ring-1 focus:ring-red-600 disabled:opacity-60"
              />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
            >
              {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {isDeleting ? 'Excluindo…' : 'Excluir tudo'}
            </button>
            <button
              type="button"
              onClick={reset}
              disabled={isDeleting}
              className="px-4 py-2 rounded-xl border border-quantum-border hover:bg-quantum-bgSecondary text-quantum-fgMuted text-sm font-medium transition-colors disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
