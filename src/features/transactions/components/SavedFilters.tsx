// MOV03 lote 3: filtros salvos da sessão.
// Guardados só na memória enquanto o app está aberto: nada vai para o
// navegador nem para o banco, e trocar de conta apaga a lista.
import { Bookmark, X } from 'lucide-react';
import type { FilterSnapshot } from '../hooks/useTransactionFilters';

export const MAX_SAVED_FILTERS = 5;

export interface SavedFilter { id: string; label: string; filters: FilterSnapshot }

interface Props {
  saved: SavedFilter[];
  /** Filtro atual, quando pode ser salvo (há filtro e ele é válido). */
  current: { label: string; filters: FilterSnapshot } | null;
  onSave: () => void;
  onApply: (f: SavedFilter) => void;
  onRemove: (id: string) => void;
}

export const sameFilters = (a: FilterSnapshot, b: FilterSnapshot) =>
  (Object.keys(a) as (keyof FilterSnapshot)[]).every(k => a[k] === b[k]);

export function SavedFilters({ saved, current, onSave, onApply, onRemove }: Props) {
  const alreadySaved = !!current && saved.some(s => sameFilters(s.filters, current.filters));
  if (!saved.length && !current) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-quantum-border px-4 py-2 text-xs">
      {saved.length > 0 && (
        <ul aria-label="Filtros salvos" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {saved.map(s => (
            <li key={s.id} className="inline-flex max-w-full items-center rounded-lg border border-quantum-border bg-quantum-bgSecondary">
              <button
                type="button"
                onClick={() => onApply(s)}
                aria-label={`Usar filtro salvo: ${s.label}`}
                className="min-h-11 max-w-[16rem] truncate px-2.5 text-quantum-fg hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
              >
                {s.label}
              </button>
              <button
                type="button"
                onClick={() => onRemove(s.id)}
                aria-label={`Remover filtro salvo: ${s.label}`}
                className="grid min-h-11 min-w-11 place-items-center text-quantum-fgMuted hover:text-quantum-red focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {current && !alreadySaved && (
        <button
          type="button"
          onClick={onSave}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-quantum-fgMuted hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
        >
          <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
          Salvar este filtro
        </button>
      )}
      {current && !alreadySaved && saved.length >= MAX_SAVED_FILTERS && (
        <span className="text-quantum-fgMuted">Até {MAX_SAVED_FILTERS}; o mais antigo sai.</span>
      )}
      <span className="sr-only">Os filtros salvos ficam só enquanto o app estiver aberto.</span>
    </div>
  );
}
