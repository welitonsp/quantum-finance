import { useEffect, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { readDependentCount, saveDependentCount } from './dependentCountStore';

interface Props {
  uid: string;
  year: number;
  value: string;
  change: (value: string) => void;
  sync: boolean;
}

export default function DependentCount({ uid, year, value, change, sync }: Props) {
  const [saved, setSaved] = useState<number | null>();
  const [state, setState] = useState<'idle' | 'saving' | 'error' | 'conflict' | 'loading' | 'offline'>(sync ? 'loading' : 'idle');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!sync) return;
    let active = true;
    void readDependentCount(uid, year).then(n => {
      if (!active) return;
      setSaved(n);
      change(String(n ?? 0));
      setState('idle');
    }).catch(() => {
      if (active) setState('offline');
    });
    return () => { active = false; };
  }, [uid, year, change, sync, attempt]);

  function reload() {
    setState('loading');
    setAttempt(n => n + 1);
  }
  const count = /^\d{1,2}$/.test(value) ? Number(value) : null;
  const busy = state === 'saving' || state === 'loading';
  const step = 'grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-quantum-border text-quantum-accent hover:bg-quantum-card disabled:opacity-40';

  async function save() {
    if (busy || saved === undefined || count === null || saved === count) return;
    setState('saving');
    try {
      if (!await saveDependentCount(uid, year, saved, count)) {
        setState('conflict');
        return;
      }
      setSaved(count);
      setState('idle');
    } catch {
      setState('error');
    }
  }

  return (
    <div className="rounded-xl bg-quantum-cardHover p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 grow basis-60 flex-wrap items-center justify-between gap-2">
          <span className="font-medium">Dependentes</span>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Remover dependente" className={step}
              disabled={busy || !count} onClick={() => change(String((count ?? 1) - 1))}>
              <Minus aria-hidden="true" size={18} />
            </button>
            <input aria-label="Dependentes" inputMode="numeric" autoComplete="off"
              className="h-11 w-12 rounded-lg bg-quantum-card text-center font-semibold tabular-nums"
              disabled={busy} value={value} aria-invalid={count === null}
              onChange={e => change(e.target.value)} />
            <button type="button" aria-label="Adicionar dependente" className={step}
              disabled={busy || (count ?? 0) >= 99} onClick={() => change(String((count ?? 0) + 1))}>
              <Plus aria-hidden="true" size={18} />
            </button>
          </div>
        </div>
        {state === 'loading' ? <span role="status">Carregando…</span> : state === 'conflict' || state === 'offline' ? <button type="button" className="min-h-11 px-2 text-quantum-accent" onClick={reload}>Recarregar</button>
          : saved !== undefined && (saved === count
            ? <span className="text-xs text-quantum-fgMuted" role="status">Salvo · {year}</span>
            : <button type="button" className="min-h-11 rounded-lg bg-quantum-card px-3 font-medium text-quantum-accent disabled:opacity-50"
              disabled={busy || count === null} onClick={save}>{busy ? 'Salvando…' : 'Salvar em ' + year}</button>)}
      </div>
      {state !== 'loading' && count === null && <p role="alert">Use um número inteiro de 0 a 99.</p>}
      {state === 'offline' && <p role="alert">Cadastro indisponível. A quantidade digitada vale só para esta simulação.</p>}
      {state === 'error' && <p role="alert">Não foi possível salvar. Tente novamente.</p>}
      {state === 'conflict' && <p role="alert">A quantidade mudou em outro dispositivo. Recarregue antes de editar.</p>}
    </div>
  );
}
