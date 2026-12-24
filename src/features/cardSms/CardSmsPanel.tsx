import { useState } from 'react';
import { MessageSquareText, Trash2 } from 'lucide-react';
import { ModuleSection, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { CARD_SMS_LIST_LIMIT, useCardSms, type CardSmsSetup } from './useCardSms';

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function CopyField({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
    } catch { setState('failed'); }
  };
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-quantum-border p-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-quantum-fg">{label}</p>
        <p className="select-all break-all font-mono text-xs text-quantum-fgMuted">{value}</p>
        {state === 'failed' && <p role="alert" className="text-xs text-[var(--q-badge-danger-fg)]">Não copiou. Selecione o texto e copie à mão.</p>}
      </div>
      <button type="button" onClick={() => { void copy(); }} className={`${moduleSecondaryButton} shrink-0`}>
        <span aria-live="polite">{state === 'copied' ? 'Copiado' : 'Copiar'}</span><span className="sr-only"> {label}</span>
      </button>
    </div>
  );
}

function SetupGuide({ setup }: { setup: CardSmsSetup }) {
  return (
    <div className="space-y-3 text-sm text-quantum-fg">
      <p className="font-medium">Copie agora: a chave não aparece de novo depois que você sair desta tela.</p>
      <CopyField label="Endereço" value={setup.url} />
      <CopyField label="Valor de apikey" value={setup.apiKey} />
      <CopyField label="Sua chave (p_key)" value={setup.key} />
      <p className="font-medium">No iPhone, no app Atalhos:</p>
      <ol className="list-decimal space-y-1.5 pl-5 text-quantum-fgMuted">
        <li>Em Automação, toque em + e escolha Mensagem.</li>
        <li>Em Remetente, escolha o contato do banco. Se o número não aparecer, use Mensagem Contém com uma palavra que vem em todo SMS de compra.</li>
        <li>Marque Executar Imediatamente e avance para uma automação em branco.</li>
        <li>Adicione a ação Obter Conteúdo de URL e cole o Endereço.</li>
        <li>Mude o método para POST. Em Cabeçalhos, crie <strong>apikey</strong> e cole o valor.</li>
        <li>Em Corpo da Solicitação, deixe JSON e crie dois campos de texto: <strong>p_key</strong>, com a sua chave, e <strong>p_text</strong>, com a variável Entrada do Atalho.</li>
        <li>Salve. O próximo SMS do cartão aparece na lista desta tela.</li>
      </ol>
    </div>
  );
}

/** Liga a entrada de SMS do cartão, cancela a chave e mostra o que chegou. */
export function CardSmsPanel({ uid }: { uid: string }) {
  const sms = useCardSms(uid);
  const [confirming, setConfirming] = useState<'replace' | 'revoke' | null>(null);

  if (sms.status === 'loading') return <p role="status" className="text-sm text-quantum-fgMuted">Carregando SMS do cartão...</p>;

  const confirm = () => {
    const action = confirming === 'revoke' ? sms.revokeKey : sms.createKey;
    setConfirming(null);
    void action();
  };

  return (
    <ModuleSection
      testId="sms-cartao"
      icon={MessageSquareText}
      title="SMS do cartão"
      description="O iPhone repassa ao Quantum os avisos de compra do banco. Por enquanto eles só ficam guardados aqui: nenhum vira lançamento."
      actions={sms.status === 'ready' && !sms.keyInfo && (
        <button type="button" disabled={sms.busy} onClick={() => { void sms.createKey(); }} className={modulePrimaryButton}>
          {sms.busy ? 'Aguarde...' : 'Criar chave'}
        </button>
      )}
    >
      <div className="space-y-4">
        {sms.status === 'unavailable' && <p role="alert" className="text-sm text-quantum-fgMuted">Não foi possível abrir os SMS do cartão agora. Recarregue a página para tentar de novo.</p>}
        {sms.error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{sms.error}</p>}

        {sms.keyInfo && (
          <div className="space-y-3">
            <p className="text-sm text-quantum-fg">
              Chave criada em {when(sms.keyInfo.createdAt)}. {sms.keyInfo.lastUsedAt ? `Último SMS em ${when(sms.keyInfo.lastUsedAt)}.` : 'Nenhum SMS chegou com ela ainda.'}
            </p>
            {confirming ? (
              <div role="group" aria-label="Confirmar" className="space-y-2 rounded-xl border border-quantum-border p-3">
                <p className="text-sm text-quantum-fg">
                  {confirming === 'revoke'
                    ? 'O iPhone para de enviar na hora. Os SMS já recebidos continuam aqui.'
                    : 'A chave atual para de funcionar e você precisa colar a nova no app Atalhos.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={confirm} className={modulePrimaryButton}>{confirming === 'revoke' ? 'Cancelar a chave' : 'Trocar a chave'}</button>
                  <button type="button" onClick={() => setConfirming(null)} className={moduleSecondaryButton}>Voltar</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={sms.busy} onClick={() => { void sms.refresh(); }} className={moduleSecondaryButton}>Atualizar</button>
                <button type="button" disabled={sms.busy} onClick={() => setConfirming('replace')} className={moduleSecondaryButton}>Trocar chave</button>
                <button type="button" disabled={sms.busy} onClick={() => setConfirming('revoke')} className={moduleSecondaryButton}>Cancelar chave</button>
              </div>
            )}
          </div>
        )}

        {sms.setup && <SetupGuide setup={sms.setup} />}

        {sms.messages.length > 0 && (
          <section aria-label="SMS recebidos" className="space-y-2">
            <h4 className="text-sm font-medium text-quantum-fg">
              {sms.messages.length === CARD_SMS_LIST_LIMIT ? `Últimos ${CARD_SMS_LIST_LIMIT} SMS` : 'SMS recebidos'}
            </h4>
            <ul className="divide-y divide-quantum-border rounded-xl border border-quantum-border px-3">
              {sms.messages.map(item => (
                <li key={item.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="whitespace-pre-wrap break-words text-sm text-quantum-fg">{item.body}</p>
                    <p className="text-xs text-quantum-fgMuted">{when(item.receivedAt)}</p>
                  </div>
                  <button type="button" disabled={sms.busy} onClick={() => { void sms.removeMessage(item.id); }}
                    aria-label={`Apagar SMS de ${when(item.receivedAt)}`}
                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-quantum-fgMuted hover:text-quantum-fg">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </ModuleSection>
  );
}
