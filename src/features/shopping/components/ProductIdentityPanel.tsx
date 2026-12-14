import { useMemo, useState } from 'react';
import { Tags } from 'lucide-react';
import type { PriceObservation } from '../../../shared/types/shopping';
import { normalizeProductDescription, summarizeProductFamilies } from '../lib/productIdentity';
import { applyProductAlias, resolveProductAlias, type ProductAlias } from '../lib/productAlias';

interface Props {
  observations: readonly PriceObservation[];
  aliases?: readonly ProductAlias[] | undefined;
}

/** Visão local da identidade dos produtos. Famílias não representam SKUs
 * idênticos, e registros estimados do histórico não são despesas realizadas. */
export default function ProductIdentityPanel({ observations, aliases }: Props) {
  const [query, setQuery] = useState('');
  const families = useMemo(() => summarizeProductFamilies(observations, aliases ? identity =>
    applyProductAlias(identity, resolveProductAlias(identity, aliases)) : undefined), [observations, aliases]);
  const normalizedQuery = normalizeProductDescription(query);
  const visible = families.filter(group => !normalizedQuery ||
    normalizeProductDescription(group.family + ' ' + group.category + ' ' + group.descriptions.join(' ')).includes(normalizedQuery));
  const recognized = families.filter(group => !group.needsReview);
  const reviewCount = families.reduce((count, group) => count + (group.needsReview ? group.observationCount : 0), 0);

  if (!families.length) return null;
  return (
    <section aria-label="Identidade dos produtos" className="bg-quantum-card rounded-xl border border-quantum-border p-4 space-y-3">
      <div className="flex items-start gap-2">
        <Tags size={18} className="text-quantum-accent shrink-0 mt-0.5" />
        <div>
          <h2 className="font-semibold text-sm text-quantum-fg">Inteligência de produtos</h2>
          <p className="text-xs text-quantum-muted">Famílias e categorias locais e confirmações por descrição exata do histórico carregado. Não são produtos comerciais idênticos nem totais de despesas.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-quantum-border p-3">
          <p className="text-xs text-quantum-muted">Famílias identificadas</p>
          <p className="text-lg font-semibold text-quantum-fg">{recognized.length}</p>
        </div>
        <div className="rounded-lg border border-quantum-border p-3">
          <p className="text-xs text-quantum-muted">Observações a revisar</p>
          <p className="text-lg font-semibold text-quantum-fg">{reviewCount}</p>
        </div>
      </div>
      <label className="block text-xs text-quantum-muted">
        Buscar família, categoria ou descrição
        <input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Ex.: arroz"
          className="mt-1 w-full rounded-lg bg-quantum-bg border border-quantum-border px-3 py-2 text-sm text-quantum-fg" />
      </label>
      <ul className="divide-y divide-quantum-border max-h-72 overflow-y-auto">
        {visible.map(group => (
          <li key={group.key} className="py-2">
            <details>
              <summary className="cursor-pointer text-sm text-quantum-fg">
                <span className="font-medium">{group.family}</span>
                <span className="text-xs text-quantum-muted ml-2">{group.category} · {group.observationCount} {group.observationCount === 1 ? 'observação' : 'observações'}</span>
              </summary>
              <p className="pt-2 text-xs text-quantum-muted">
                {group.needsReview ? 'Classificação pendente; nenhuma identidade foi inferida.' : 'Descrições de uma família, sem fusão de marcas ou embalagens.'}
              </p>
              <ul className="pl-3 pt-1 space-y-1 text-xs text-quantum-fg">
                {group.descriptions.map(description => <li key={description}>{description}</li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="text-xs text-quantum-muted">Nenhum produto encontrado.</p>}
    </section>
  );
}
