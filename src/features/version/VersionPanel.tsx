import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { moduleCard, modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { RELEASE_NOTES } from './releaseNotes';
import { checkPublishedVersion, updateApp, type VersionStatus } from './publishedVersion';

const FIRST_NOTES = 6;

const formatDate = (iso: string) => iso.split('-').reverse().join('/');

export default function VersionPanel() {
  const [status, setStatus] = useState<VersionStatus | 'checking'>('checking');
  const [updating, setUpdating] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let active = true;
    void checkPublishedVersion().then(result => { if (active) setStatus(result); });
    return () => { active = false; };
  }, []);

  const notes = showAll ? RELEASE_NOTES : RELEASE_NOTES.slice(0, FIRST_NOTES);
  const hidden = RELEASE_NOTES.length - notes.length;

  return (
    <div className="space-y-5">
      <div className={`${moduleCard} flex flex-wrap items-center justify-between gap-4 p-4`}>
        <div>
          <p className="text-sm text-quantum-fgMuted">Versão aberta neste aparelho</p>
          <p className="text-3xl font-semibold tabular-nums text-quantum-fg" data-testid="app-version">{__APP_VERSION__}</p>
          {__APP_COMMIT__ && <p className="text-xs text-quantum-fgMuted">Código {__APP_COMMIT__}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm text-quantum-fg" role="status">
          {status === 'checking' && <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Conferindo a versão publicada</>}
          {status === 'current' && <><CheckCircle2 className="h-4 w-4 text-quantum-accent" aria-hidden="true" /> É a mais recente</>}
          {status === 'unknown' && <><WifiOff className="h-4 w-4 text-quantum-fgMuted" aria-hidden="true" /> Não foi possível conferir a versão publicada</>}
          {status === 'outdated' && (
            <>
              <span>Há uma versão mais nova publicada</span>
              <button
                type="button"
                disabled={updating}
                onClick={() => { setUpdating(true); void updateApp(); }}
                className={`${modulePrimaryButton} min-h-[44px]`}
              >
                <RefreshCw className={`h-4 w-4 ${updating ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
                {updating ? 'Atualizando' : 'Atualizar agora'}
              </button>
            </>
          )}
        </div>
      </div>

      <ol className="space-y-3" aria-label="Notas de versão">
        {notes.map(note => (
          <li key={note.version} className={`${moduleCard} p-4`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <h4 className="text-sm font-semibold text-quantum-fg">
                <span className="tabular-nums">{note.version}</span> · {note.title}
              </h4>
              <p className="text-xs text-quantum-fgMuted">{formatDate(note.date)} · {note.by.join(' e ')}</p>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-quantum-fgMuted">
              {note.changes.map(change => <li key={change}>{change}</li>)}
            </ul>
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="min-h-[44px] w-full rounded-xl border border-quantum-border text-sm font-medium text-quantum-fg transition-colors hover:bg-quantum-cardHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
        >
          {hidden === 1 ? 'Mostrar a versão anterior' : `Mostrar as ${hidden} versões anteriores`}
        </button>
      )}
    </div>
  );
}
