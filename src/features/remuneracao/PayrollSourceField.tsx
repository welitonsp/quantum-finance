import { useEffect, useId, useState } from 'react';
import { listPayrollSources } from './payrollHistory';

/** Fontes já salvas pelo titular; falha silenciosa (a sugestão é só conforto). */
export function usePayrollSources(uid: string): string[] {
  const [sources, setSources] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    listPayrollSources(uid, controller.signal).then(setSources).catch(() => setSources([]));
    return () => controller.abort();
  }, [uid]);
  return sources;
}

/**
 * Campo "Fonte pagadora" que sugere os nomes já usados, para o mesmo pagador não
 * virar duas fontes no histórico por um nome escrito de outro jeito (auditoria 17/12).
 */
export default function PayrollSourceField({ uid, id, value, disabled, onChange }: {
  uid: string; id: string; value: string; disabled?: boolean; onChange: (value: string) => void;
}) {
  const listId = useId();
  const sources = usePayrollSources(uid);
  const [touched, setTouched] = useState(false);
  // Preenche com a fonte mais recente enquanto a pessoa não digitou nada.
  useEffect(() => {
    if (!touched && !value && sources[0]) onChange(sources[0]);
  }, [touched, value, sources, onChange]);
  return <>
    <label htmlFor={id} className="block font-medium">Fonte pagadora</label>
    <input id={id} value={value} maxLength={80} disabled={disabled} list={sources.length ? listId : undefined}
      onChange={event => { setTouched(true); onChange(event.target.value); }}
      className="w-full rounded border border-quantum-border bg-quantum-bg px-3 py-2 sm:max-w-sm" />
    {sources.length > 0 && <>
      <datalist id={listId}>{sources.map(s => <option key={s} value={s} />)}</datalist>
      <p className="text-xs text-quantum-fgMuted">Use o mesmo nome das folhas já salvas para o histórico ficar numa fonte só.</p>
    </>}
  </>;
}
