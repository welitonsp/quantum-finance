import { useRef, type ReactNode } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import LoginScreen from '../../components/LoginScreen';
import MfaPanelSupabase from '../../features/settings/MfaPanelSupabase';
import { useSupabaseAuth } from './useSupabaseAuth';
import type { AppUser } from './appUser';
import { IdleLock } from './IdleLock';
import { clearLastActivity } from './useIdleLock';

interface Props {
  /** Renderiza o app autenticado; só é chamado com sessão aal2. */
  children: (user: AppUser, logout: () => Promise<void>) => ReactNode;
}

/**
 * Porta de entrada do login pelo Supabase (Google ou e-mail e senha + TOTP).
 * Carregada sob demanda (React.lazy) só quando VITE_AUTH_PROVIDER=supabase,
 * para o supabase-js não pesar no bundle enquanto o app roda no Firebase.
 */
export default function SupabaseAuthGate({ children }: Props) {
  const { ready, stage, appUser, login, loginWithEmail, signUpWithEmail, submitMfaCode, cancelMfa, logout } = useSupabaseAuth();

  // Só um código digitado agora recomeça o prazo de inatividade. Passar pela
  // tela de entrada não basta: ela também aparece quando a sessão não pôde ser lida.
  const freshLoginRef = useRef(false);
  if (stage === 'needs_enrollment') freshLoginRef.current = true;

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-quantum-bg text-quantum-accent font-semibold animate-pulse">
        Abrindo o Quantum Finance...
      </div>
    );
  }

  if (stage === 'needs_enrollment') {
    // Verificação em duas etapas obrigatória: sem fator verificado, nenhum dado
    // abre. Ao confirmar o código a sessão vira aal2 e o gate libera sozinho.
    return (
      <main className="flex min-h-screen items-center justify-center bg-quantum-bg p-4">
        <Toaster
          position="bottom-right"
          toastOptions={{ style: { background: '#1e293b', color: '#fff', borderRadius: '12px' } }}
        />
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-quantum-border bg-quantum-bgSecondary p-6">
          <h1 className="text-lg font-semibold text-quantum-fg">Proteja sua conta para continuar</h1>
          <p className="text-sm text-quantum-fgMuted">
            O Quantum Finance guarda dados bancários, por isso exige um código do app
            autenticador do celular a cada login. Leva um minuto e é feito uma vez só.
          </p>
          <MfaPanelSupabase />
          <button
            type="button"
            onClick={() => {
              void logout().catch(() => toast.error('Erro ao sair.'));
            }}
            className="text-xs text-quantum-fgMuted underline hover:text-quantum-fg"
          >
            Sair e entrar com outra conta
          </button>
        </div>
      </main>
    );
  }

  if (!appUser) {
    return (
      <LoginScreen
        onLogin={login}
        emailAuth={{ onSignIn: loginWithEmail, onSignUp: signUpWithEmail }}
        mfaPending={stage === 'needs_mfa'}
        onSubmitMfaCode={async (code) => {
          // Antes do envio: a sessão pode abrir o app antes de a chamada voltar.
          freshLoginRef.current = true;
          try {
            await submitMfaCode(code);
            toast.success('Bem-vindo de volta.');
          } catch {
            freshLoginRef.current = false;
            toast.error('Código inválido ou expirado. Tente novamente.');
          }
        }}
        onCancelMfa={() => {
          void cancelMfa().catch(() => toast.error('Erro ao sair.'));
        }}
      />
    );
  }

  const leave = async () => {
    await logout();
    freshLoginRef.current = false;
    clearLastActivity();
  };
  return (
    <IdleLock key={appUser.uid} freshLogin={freshLoginRef.current} onVerify={submitMfaCode} onLogout={leave}>
      {children(appUser, leave)}
    </IdleLock>
  );
}
