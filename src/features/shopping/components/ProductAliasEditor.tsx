import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import type { ProductIdentity } from '../lib/productIdentity';
import { applyProductAlias, buildAliasTarget, CONFIRMED_CATEGORIES, makeAliasEvent, resolveProductAlias,
  validConfirmedFamily, type AliasScope, type ConfirmedCategory, type ProductAlias, type ProductAliasEvent } from '../lib/productAlias';
import type { ProductAliasMemory } from '../hooks/useProductAliasMemory';

interface Props {
  identity: ProductIdentity;
  memory: ProductAliasMemory;
}

/** Confirmação explícita de família; nada é gravado por uma sugestão de IA
 * ou pela abertura do importador. Escopo geral requer escolha consciente. */
export default function ProductAliasEditor({ identity, memory }: Props) {
  const initialAlias = resolveProductAlias(identity, memory.aliases);
  const resolved = applyProductAlias(identity, initialAlias);
  const issuerTarget = buildAliasTarget(identity, 'issuer');
  const generalTarget = buildAliasTarget(identity, 'description');
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<AliasScope>(initialAlias?.scope ?? (issuerTarget ? 'issuer' : 'description'));
  const [family, setFamily] = useState(resolved.family ?? '');
  const [category, setCategory] = useState<ConfirmedCategory | ''>(resolved.category === 'Não classificado' ? '' : resolved.category);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const pending = useRef<ProductAliasEvent | null>(null);
  const target = scope === 'issuer' ? issuerTarget : generalTarget;

  if (!memory.enabled || !generalTarget) return null;

  function edit() {
    setFamily(resolved.family ?? '');
    setCategory(resolved.category === 'Não classificado' ? '' : resolved.category);
    setScope(initialAlias?.scope ?? (issuerTarget ? 'issuer' : 'description'));
    setOpen(true);
  }

  async function save(eventType: 'confirm' | 'revert', alias?: ProductAlias) {
    if (locked.current || !memory.ready) return;
    const chosen = eventType === 'revert' ? alias : target;
    if (!chosen) return;
    const requestId = pending.current?.request_id ?? crypto.randomUUID();
    let event = makeAliasEvent(chosen, requestId, eventType, family, category || undefined);
    if (!event) return;
    if (pending.current && JSON.stringify(pending.current) !== JSON.stringify(event)) {
      event = makeAliasEvent(chosen, crypto.randomUUID(), eventType, family, category || undefined);
      if (!event) return;
    }
    pending.current = event;
    locked.current = true;
    setBusy(true);
    try {
      await memory.record(event);
      pending.current = null;
      setOpen(false);
      toast.success(eventType === 'confirm' ? 'Classificação guardada na sua memória de produtos.' : 'Classificação revertida; histórico preservado.');
    } catch {
      toast.error('Não foi possível verificar a gravação. Tente novamente com a mesma correção.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="pl-6 space-y-2">
      {!memory.ready && (
        <button type="button" disabled={busy || memory.loading}
          onClick={() => void memory.refresh().then(ready => {
            if (!ready) toast.error('Memória ainda indisponível. Tente novamente.');
          })} className="text-xs text-quantum-accent underline disabled:opacity-50">
          {memory.loading ? 'Atualizando memória…' : 'Recarregar memória para continuar'}
        </button>
      )}
      {!open && (
        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" onClick={edit} disabled={!memory.ready || busy}
            className="text-xs text-quantum-accent disabled:opacity-50">
            {initialAlias ? 'Corrigir classificação' : 'Confirmar família / categoria'}
          </button>
          {initialAlias && <button type="button" disabled={!memory.ready || busy}
            onClick={() => void save('revert', initialAlias)} className="text-xs text-quantum-muted underline disabled:opacity-50">
            Reverter classificação
          </button>}
          {!memory.ready && <span className="text-xs text-quantum-muted">Memória não disponível.</span>}
        </div>
      )}
      {open && (
        <div className="rounded-lg border border-quantum-border p-3 space-y-2">
          <p className="text-xs text-quantum-muted">A correção aplica-se à família e categoria. Não une produtos comerciais, não altera valores e não grava a nota.</p>
          <label className="block text-xs text-quantum-muted">Família
            <input value={family} maxLength={80} onChange={event => setFamily(event.target.value)}
              disabled={busy} className="mt-1 w-full rounded-lg bg-quantum-bg border border-quantum-border px-2 py-1 text-sm text-quantum-fg" />
          </label>
          <label className="block text-xs text-quantum-muted">Categoria
            <select value={category} onChange={event => setCategory(event.target.value as ConfirmedCategory | '')}
              disabled={busy} className="mt-1 w-full rounded-lg bg-quantum-bg border border-quantum-border px-2 py-1 text-sm text-quantum-fg">
              <option value="">Selecione</option>
              {CONFIRMED_CATEGORIES.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label className="block text-xs text-quantum-muted">Escopo da memória
            <select value={scope} onChange={event => setScope(event.target.value as AliasScope)}
              disabled={busy} className="mt-1 w-full rounded-lg bg-quantum-bg border border-quantum-border px-2 py-1 text-sm text-quantum-fg">
              {issuerTarget && <option value="issuer">Somente este emitente, código e descrição</option>}
              <option value="description">Mesma descrição exata em todos os emitentes</option>
            </select>
          </label>
          {scope === 'description' && <p className="text-xs text-quantum-muted">Abrange somente este texto normalizado. Não confirma igualdade de marca, peso ou SKU.</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy || !memory.ready || !target || !validConfirmedFamily(family, category)}
              onClick={() => void save('confirm')} className="bg-quantum-accent text-[var(--q-on-accent)] rounded-lg px-3 py-2 text-xs disabled:opacity-50">
              {busy ? 'Registrando…' : 'Confirmar e guardar classificação'}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="text-xs text-quantum-muted">Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
