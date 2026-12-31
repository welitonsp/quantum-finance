import { Sparkles, X } from 'lucide-react';
import { moduleCard, modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { RELEASE_NOTES } from './releaseNotes';
import { compareVersions } from './versionNumber';

const MAX_TITLES = 3;

interface Props {
  since: string | null;
  onOpen: () => void;
  onDismiss: () => void;
}

/** Aviso no alto da tela depois que o app muda de versão. Fica até a pessoa ver ou fechar. */
export default function VersionNewsCard({ since, onOpen, onDismiss }: Props) {
  const fresh = since ? RELEASE_NOTES.filter(note => compareVersions(note.version, since) > 0) : RELEASE_NOTES;
  const titles = fresh.slice(0, MAX_TITLES);

  return (
    <section aria-labelledby="versao-nova-titulo" data-testid="version-news" className={`${moduleCard} mb-4 flex items-start gap-3 p-4`}>
      <Sparkles aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-quantum-accent" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="versao-nova-titulo" className="text-sm font-semibold text-quantum-fg">
            O app foi atualizado para a versão {__APP_VERSION__}
          </h2>
          <ul className="mt-1 space-y-0.5 text-sm text-quantum-fgMuted">
            {titles.map(note => <li key={note.version}><span className="tabular-nums">{note.version}</span> · {note.title}</li>)}
          </ul>
        </div>
        <button type="button" onClick={onOpen} className={`${modulePrimaryButton} min-h-11`}>Ver novidades</button>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar aviso de versão"
        className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
      >
        <X aria-hidden="true" className="h-5 w-5" />
      </button>
    </section>
  );
}
