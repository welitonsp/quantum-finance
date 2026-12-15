import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { makeAliasEvent, type ProductAlias, type ProductAliasEvent } from '../lib/productAlias';
import type { ProductAliasMemory } from '../hooks/useProductAliasMemory';

export default function ProductAliasMemoryPanel({ memory }: { memory: ProductAliasMemory }) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const locked = useRef(false);
  const pending = useRef<ProductAliasEvent | null>(null);
  if (!memory.enabled) return null;

  async function revert(alias: ProductAlias) {
    if (locked.current || !memory.ready) return;
    let event = makeAliasEvent(alias, pending.current?.request_id ?? crypto.randomUUID(), 'revert');
    if (!event) return;
    if (pending.current && JSON.stringify(pending.current) !== JSON.stringify(event)) {
      event = makeAliasEvent(alias, crypto.randomUUID(), 'revert');
      if (!event) return;
    }
    pending.current = event;
    locked.current = true;
    setBusyId(alias.id);
    try {
      await memory.record(event);
      pending.current = null;
      toast.success('Classificação revertida. As notas e os preços permanecem intactos.');
    } catch {
      toast.error('Não foi possível verificar a reversão. Tente novamente.');
    } finally {
      locked.current = false;
      setBusyId(null);
    }
  }

  return (
    <section aria-label="Memória de classificações" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-2">
      <h2 className="text-sm font-semibold text-quantum-fg">Memória de classificações</h2>
      <p className="text-xs text-quantum-muted">Confirmações pessoais das descrições fiscais. Famílias não equivalem a SKUs; rever a classificação não muda notas nem preços.</p>
      {memory.loading && <p className="text-xs text-quantum-muted">Carregando memória…</p>}
      {!memory.loading && !memory.ready && (
        <button type="button" onClick={() => void memory.refresh()} className="text-xs text-quantum-accent">
          Memória indisponível — tentar novamente
        </button>
      )}
      {memory.ready && memory.aliases.length === 0 && <p className="text-xs text-quantum-muted">Nenhuma classificação confirmada. Revise os itens ao importar uma NFC-e.</p>}
      {memory.ready && memory.aliases.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-medium text-quantum-fg">{memory.aliases.length} classificações ativas</summary>
          <ul className="max-h-72 overflow-y-auto mt-2 divide-y divide-quantum-border">
            {memory.aliases.map(alias => (
              <li key={alias.id} className="py-2 space-y-1">
                <p className="text-xs text-quantum-muted">{alias.source_description}</p>
                <p className="text-sm text-quantum-fg">{alias.family} · {alias.category}</p>
                <p className="text-xs text-quantum-muted">{alias.scope === 'issuer' ? 'Escopo: emitente e código' : 'Escopo: descrição exata'}</p>
                <button type="button" onClick={() => void revert(alias)} disabled={busyId !== null} className="text-xs text-quantum-accent disabled:opacity-50">
                  {busyId === alias.id ? 'Revertendo…' : 'Reverter classificação'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
