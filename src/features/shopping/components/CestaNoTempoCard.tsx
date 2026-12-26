// Sua cesta no tempo: o que deve estar acabando (pela frequência de compra)
// e quanto a cesta subiu ou caiu nos preços que você mesmo pagou.
import { useState } from 'react';
import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../../../shared/types/money';
import { formatBpsPct, type BasketInflation } from '../lib/basketInflation';
import { formatMonthBr, type OfficialComparison } from '../lib/officialFoodInflation';
import type { RestockSuggestion } from '../lib/restock';

interface Props {
  restock: RestockSuggestion[];
  inflation: BasketInflation | null;
  /** Mesmo período no IPCA de alimentação no domicílio (IBGE), quando deu para buscar. */
  official?: OfficialComparison | null;
  onCreateRestockList: (items: RestockSuggestion[]) => Promise<void>;
}

function br(iso: string): string {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
}

function quando(dueInDays: number): string {
  if (dueInDays < 0) return `passou ${-dueInDays} ${dueInDays === -1 ? 'dia' : 'dias'}`;
  if (dueInDays === 0) return 'hoje';
  return `em ${dueInDays} ${dueInDays === 1 ? 'dia' : 'dias'}`;
}

function pontos(bps: number): string {
  const v = (Math.abs(bps) / 100).toFixed(2).replace('.', ',');
  return `${v} ${Math.abs(bps) === 100 ? 'ponto percentual' : 'pontos percentuais'}`;
}

export default function CestaNoTempoCard({ restock, inflation, official = null, onCreateRestockList }: Props) {
  const [creating, setCreating] = useState(false);

  async function handleCreate() {
    setCreating(true);
    try {
      await onCreateRestockList(restock);
    } catch {
      toast.error('Não foi possível criar a lista de reposição.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <section data-testid="cesta-no-tempo" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-4">
      <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
        <RefreshCw size={16} className="text-blue-400" /> Sua cesta no tempo
      </h2>

      {restock.length > 0 && (
        <div data-testid="reposicao" className="space-y-2">
          <p className="text-xs text-quantum-muted">Pelo ritmo das suas compras, estes devem estar acabando:</p>
          <ul className="space-y-1">
            {restock.slice(0, 8).map((s) => (
              <li key={s.productKey} className="flex justify-between gap-2 text-sm">
                <span className="text-quantum-fg truncate">{s.displayName}</span>
                <span className="text-xs text-quantum-muted shrink-0">
                  a cada {s.everyDays} dias · {quando(s.dueInDays)}
                </span>
              </li>
            ))}
          </ul>
          <button
            onClick={handleCreate}
            disabled={creating}
            className="px-3 py-1.5 text-xs bg-quantum-accent hover:bg-quantum-accent/90 disabled:opacity-50 text-[var(--q-on-accent)] rounded-lg font-medium"
          >
            Criar lista com {restock.length === 1 ? 'este item' : `estes ${restock.length} itens`}
          </button>
        </div>
      )}

      {inflation && (
        <div data-testid="inflacao-cesta" className="space-y-1">
          <p className="text-sm text-quantum-fg flex items-center gap-2">
            {inflation.bps > 0
              ? <TrendingUp size={14} className="text-rose-400" />
              : <TrendingDown size={14} className="text-emerald-400" />}
            Sua cesta {inflation.bps > 0 ? 'subiu' : inflation.bps < 0 ? 'caiu' : 'ficou igual'}{' '}
            <span className="font-mono">{formatBpsPct(inflation.bps)}</span> de {br(inflation.from)} a {br(inflation.to)}
          </p>
          <p className="text-xs text-quantum-muted">
            {inflation.products} {inflation.products === 1 ? 'produto comprado' : 'produtos comprados'} mais de uma vez na mesma loja:{' '}
            {formatBRL(inflation.firstTotalCents)} → {formatBRL(inflation.lastTotalCents)}.
          </p>
          {inflation.topRises.length > 0 && (
            <p className="text-xs text-quantum-muted">
              Mais subiram: {inflation.topRises.map((r) => `${r.displayName} (${formatBpsPct(r.bps)})`).join(', ')}.
            </p>
          )}
          {official && (
            <p data-testid="inflacao-oficial" className="text-xs text-quantum-muted">
              {official.bps === null || official.diffBps === null
                ? `O IBGE divulgou a inflação de alimentos só até ${formatMonthBr(official.lastPublished)}. A comparação com a sua cesta aparece quando sair o resto do período.`
                : (
                  <>
                    Se cada produto tivesse acompanhado a alimentação no domicílio do IPCA (IBGE) no mesmo período, a cesta teria variado{' '}
                    <span className="font-mono">{formatBpsPct(official.bps)}</span>.{' '}
                    {official.diffBps === 0
                      ? 'Sua cesta acompanhou a inflação oficial.'
                      : `Sua cesta ficou ${pontos(official.diffBps)} ${official.diffBps > 0 ? 'acima' : 'abaixo'} da inflação oficial.`}
                  </>
                )}
            </p>
          )}
        </div>
      )}

      {restock.length === 0 && !inflation && (
        <p className="text-xs text-quantum-muted">
          Quando houver duas compras do mesmo produto em dias diferentes, aparecem aqui o que deve estar acabando e quanto a sua cesta subiu ou caiu.
        </p>
      )}
    </section>
  );
}
