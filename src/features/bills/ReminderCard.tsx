import { Bell, BellOff } from 'lucide-react';
import { usePushNotifications } from '../../shared/hooks/usePushNotifications';
import { ModuleSection, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

/** Liga o lembrete neste aparelho e explica o que falta quando não dá. */
export function ReminderCard({ uid }: { uid: string }) {
  const push = usePushNotifications(uid);
  const blocked = push.permission === 'denied';
  return (
    <ModuleSection
      testId="lembrete-contas"
      icon={Bell}
      title="Lembrete no celular"
      description="Às 8h: contas que vencem hoje ou amanhã e as que acabaram de atrasar. O aviso mostra só a quantidade, sem nomes nem valores."
      actions={push.isSupported && !blocked && (push.active ? (
        <button type="button" disabled={push.loading} onClick={() => { void push.revokePermission(); }} className={moduleSecondaryButton}>
          <BellOff className="h-4 w-4" aria-hidden="true" /> Desligar
        </button>
      ) : (
        <button type="button" disabled={push.loading} onClick={() => { void push.requestPermission(); }} className={modulePrimaryButton}>
          {push.loading ? 'Aguarde...' : 'Ligar lembrete'}
        </button>
      ))}
    >
      {push.active && (
        <p role="status" className="text-sm text-quantum-fg">
          Ligado neste aparelho.
          {push.sendTest && (
            <button type="button" disabled={push.loading} onClick={() => { void push.sendTest?.(); }}
              className="ml-2 min-h-11 font-medium text-quantum-accent hover:underline">Enviar um teste</button>
          )}
        </p>
      )}
      {push.notice && <p role="status" className="text-sm text-quantum-fgMuted">{push.notice}</p>}
      {push.needsInstall && (
        <div className="text-sm text-quantum-fg">
          <p>No iPhone, o aviso só funciona com o app na Tela de Início:</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-quantum-fgMuted">
            <li>No Safari, toque em Compartilhar e em Adicionar à Tela de Início.</li>
            <li>Abra o Quantum pelo ícone novo e entre na sua conta.</li>
            <li>Volte a esta tela e toque em Ligar lembrete.</li>
          </ol>
        </div>
      )}
      {!push.isSupported && !push.needsInstall && <p className="text-sm text-quantum-fgMuted">Este navegador não recebe avisos.</p>}
      {blocked && <p className="text-sm text-[var(--q-badge-warning-fg)]">Os avisos estão bloqueados. Libere as notificações do Quantum nos ajustes do aparelho.</p>}
      {push.error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{push.error}</p>}
    </ModuleSection>
  );
}
