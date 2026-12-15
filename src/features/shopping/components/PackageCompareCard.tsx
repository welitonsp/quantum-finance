// Preço por kg ou litro: qual embalagem compensa dentro de cada família de produto.
import { Scale } from 'lucide-react';
import { formatBRL } from '../../../shared/types/money';
import type { PackageComparison } from '../lib/unitPrice';

interface Props {
  comparisons: PackageComparison[];
}

export default function PackageCompareCard({ comparisons }: Props) {
  if (comparisons.length === 0) return null;
  return (
    <section data-testid="preco-por-kg" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3">
      <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
        <Scale size={16} className="text-blue-400" /> Qual embalagem compensa
      </h2>
      <ul className="space-y-3">
        {comparisons.slice(0, 5).map((group) => {
          const cheap = group.options[0]!;
          const dear = group.options[group.options.length - 1]!;
          return (
            <li key={`${group.family}-${group.per}`} className="text-sm">
              <p className="text-quantum-fg font-medium">{group.family}</p>
              <p className="text-xs text-emerald-400">
                Mais em conta: {cheap.productName} a {formatBRL(cheap.perBase.cents)}/{group.per} ({cheap.store})
              </p>
              <p className="text-xs text-quantum-muted">
                Mais cara: {dear.productName} a {formatBRL(dear.perBase.cents)}/{group.per}
              </p>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-quantum-muted">Pelo tamanho escrito no nome do produto e pelo último preço pago.</p>
    </section>
  );
}
