// Onde comprar a lista inteira: a loja única mais barata e a divisão item a item,
// com os últimos preços já pagos (notas importadas e listas anteriores).
import { Store, Trophy } from 'lucide-react';
import { formatBRL } from '../../../shared/types/money';
import type { BasketComparison, SplitBasketQuote } from '../lib/priceIntelligence';

interface Props {
  comparison: BasketComparison;
  split: SplitBasketQuote;
}

export default function ListStoreAdvice({ comparison, split }: Props) {
  if (split.items.length === 0) {
    return (
      <section data-testid="onde-comprar" className="bg-quantum-card border border-quantum-border rounded-xl p-4">
        <h3 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
          <Store size={16} className="text-blue-400" /> Onde comprar
        </h3>
        <p className="text-xs text-quantum-muted mt-2">
          Ainda não há preço registrado na mesma unidade (kg, un…) para os itens desta lista. Importe uma nota do mercado para comparar.
        </p>
      </section>
    );
  }

  const best = comparison.bestFullCoverage;
  const splitSaves = best && split.missingProducts.length === 0 && split.stores.length > 1
    ? best.totalCents - split.totalCents
    : 0;

  return (
    <section data-testid="onde-comprar" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-2">
      <h3 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
        <Store size={16} className="text-blue-400" /> Onde comprar
      </h3>
      {best ? (
        <p className="text-sm text-quantum-fg flex items-center gap-2">
          <Trophy size={14} className="text-emerald-400 shrink-0" />
          Tudo em {best.store}: <span className="font-mono">{formatBRL(best.totalCents)}</span>
          {comparison.savingsCents > 0 && (
            <span className="text-xs text-emerald-400">({formatBRL(comparison.savingsCents)} a menos que a mais cara)</span>
          )}
        </p>
      ) : (
        <p className="text-xs text-quantum-muted">
          Nenhuma loja tem preço para todos os itens. A que cobre mais é {comparison.quotes[0]?.store ?? '—'}
          {comparison.quotes[0] ? ` (${comparison.quotes[0].coveredItems} de ${comparison.quotes[0].totalItems} itens)` : ''}.
        </p>
      )}
      {splitSaves > 0 && (
        <p data-testid="onde-comprar-dividido" className="text-sm text-quantum-fg">
          Dividindo entre {split.stores.join(' e ')}: <span className="font-mono">{formatBRL(split.totalCents)}</span>{' '}
          <span className="text-xs text-emerald-400">(economia de {formatBRL(splitSaves)})</span>
        </p>
      )}
      {split.missingProducts.length > 0 && (
        <p className="text-xs text-quantum-muted">
          {split.missingProducts.length} de {split.totalItems} itens ainda sem preço registrado na mesma unidade em nenhuma loja.
        </p>
      )}
      <p className="text-xs text-quantum-muted">Pelos últimos preços que você pagou em cada loja.</p>
    </section>
  );
}
