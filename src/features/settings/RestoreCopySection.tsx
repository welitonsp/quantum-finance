import { useId, useRef, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { shortUidHash } from '../../shared/services/DataPrivacyService';
import {
  MAX_COPY_BYTES, parseCopy, restoreCopySupabase, RestoreIncompleteError,
  type CopyPlan, type RestoredCounts, type RestoreProgress,
} from '../../shared/services/supabase/restoreCopySupabase';

interface Props {
  uid: string;
  labelFor: (table: string) => string;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** Repõe o que falta a partir do arquivo de «Baixar meus dados». */
export default function RestoreCopySection({ uid, labelFor }: Props) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<CopyPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<RestoreProgress | null>(null);
  const [result, setResult] = useState<RestoredCounts | null>(null);
  const running = progress !== null;

  const choose = async (file: File | undefined) => {
    setPlan(null);
    setResult(null);
    setError(null);
    if (!file) return;
    if (file.size > MAX_COPY_BYTES) {
      setError('O arquivo é grande demais para ser uma cópia do app.');
      return;
    }
    try {
      setPlan(parseCopy(await file.text(), await shortUidHash(uid)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.');
    } finally {
      // Permite escolher o mesmo arquivo outra vez.
      if (input.current) input.current.value = '';
    }
  };

  const restore = async () => {
    if (!plan || running) return;
    setError(null);
    setProgress({ done: 0, total: 1 });
    try {
      setResult(await restoreCopySupabase(uid, plan, setProgress));
      setPlan(null);
    } catch (err) {
      const partial = err instanceof RestoreIncompleteError;
      if (partial) setResult(err.restored);
      setError(partial
        ? `A restauração parou em ${labelFor(err.table)}. O que já voltou está salvo; restaure de novo para continuar, sem duplicar.`
        : 'Não foi possível restaurar. Tente de novo; nada fica duplicado.');
    } finally {
      setProgress(null);
    }
  };

  const restoredRows = result ? Object.entries(result).filter(([, count]) => count > 0) : [];

  return (
    <section className="bg-quantum-card border border-quantum-border rounded-2xl p-6 space-y-3" aria-labelledby={`${inputId}-title`}>
      <h2 id={`${inputId}-title`} className="text-lg font-semibold text-quantum-fg">Restaurar uma cópia</h2>
      <p className="text-sm text-quantum-fgMuted">
        Use o arquivo baixado em «Baixar meus dados» para repor o que falta. O que já existe no app não muda.
        Você confere o conteúdo antes de confirmar.
      </p>
      <label
        htmlFor={inputId}
        className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-quantum-border text-quantum-fg text-sm font-medium transition-colors focus-within:ring-2 focus-within:ring-quantum-accent ${running ? 'opacity-60' : 'cursor-pointer hover:bg-quantum-bgSecondary'}`}
      >
        <Upload className="w-4 h-4" aria-hidden="true" />
        Escolher arquivo da cópia
        <input
          ref={input} id={inputId} type="file" accept="application/json,.json" className="sr-only" disabled={running}
          onChange={e => void choose(e.target.files?.[0])}
        />
      </label>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      {plan && (
        <div className="rounded-xl border border-quantum-border p-4 space-y-3 text-sm">
          <p className="text-quantum-fg font-medium">
            {plan.exportedAt ? `Cópia de ${plan.exportedAt.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}` : 'Cópia sem data'}
          </p>
          {!plan.sameAccount && (
            <p className="text-amber-200">
              Este arquivo foi baixado por outra conta. Continue só se a conta antiga era sua e foi excluída.
            </p>
          )}
          <ul className="grid gap-x-6 gap-y-1 text-quantum-fg sm:grid-cols-2 xl:grid-cols-3">
            {plan.tables.map(({ table, rows }) => (
              <li key={table} className="flex justify-between gap-3">
                <span>{labelFor(table)}</span>
                <span className="text-quantum-fgMuted tabular-nums">{rows.length.toLocaleString('pt-BR')}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-quantum-fgMuted">
            Contas, metas e outros cadastros que você apagou depois desta cópia também voltam.
            {plan.notRestored.length > 0 && ` Não voltam por aqui: ${plan.notRestored.map(labelFor).join(', ')}.`}
            {' '}Os comprovantes anexados não ficam na cópia.
          </p>
          {plan.missingInCopy.length > 0 && (
            <p className="text-xs text-amber-200">Já faltavam nesta cópia: {plan.missingInCopy.map(labelFor).join(', ')}.</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => void restore()} disabled={running}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-quantum-accent disabled:opacity-60 text-[var(--q-on-accent)] text-sm font-medium"
            >
              {running && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {running ? 'Restaurando…' : 'Repor o que falta'}
            </button>
            {!running && (
              <button
                onClick={() => setPlan(null)}
                className="px-4 py-2 rounded-xl border border-quantum-border hover:bg-quantum-bgSecondary text-quantum-fgMuted text-sm font-medium"
              >
                Cancelar
              </button>
            )}
            {progress && (
              <progress aria-label="Andamento da restauração" value={progress.done} max={progress.total} className="h-2 flex-1 min-w-32" />
            )}
          </div>
        </div>
      )}

      {result && (
        <div role="status" className="rounded-xl border border-quantum-border p-4 space-y-2 text-sm text-quantum-fg">
          {restoredRows.length === 0 ? (
            !error && <p>Nada faltava: tudo o que está na cópia já existe no app.</p>
          ) : (
            <>
              <p className="font-medium">Voltaram:</p>
              <ul className="list-disc pl-5">
                {restoredRows.map(([table, count]) => (
                  <li key={table}>{labelFor(table)}: {plural(count, 'registro', 'registros')}</li>
                ))}
              </ul>
              <button
                onClick={() => window.location.reload()}
                className="px-3 py-1.5 rounded-lg border border-quantum-border hover:bg-quantum-bgSecondary text-sm font-medium"
              >
                Atualizar o app
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
