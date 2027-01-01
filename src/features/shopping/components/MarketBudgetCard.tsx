// Orçamento do mercado no mês: teto (orçamento de Alimentação), gasto e listas abertas.
import { useState } from 'react';
import { Wallet, Pencil } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL, fromCentavos } from '../../../shared/types/money';
import { MARKET_BUDGET_CATEGORY, parseBudgetInput, type MarketMonthSummary } from '../lib/marketBudget';

interface Props {
  /** null quando ainda não há orçamento de Alimentação no mês. */
  summary: MarketMonthSummary | null;
  monthLabel: string;
  /** Parte do teto que veio da sobra do mês anterior; não entra na edição. */
  carriedCents?: number;
  /** Falso enquanto os lançamentos não carregaram todos: aí o gasto pode estar menor que o real. */
  historyComplete: boolean;
  /** Recebe o teto em reais; cria ou atualiza o orçamento do mês. */
  onSave: (targetReais: number) => Promise<void>;
}

const BAR: Record<MarketMonthSummary['level'], string> = {
  ok: 'bg-emerald-500',
  perto: 'bg-amber-500',
  estourado: 'bg-rose-500',
};

function sobraOuPassa(cents: number): string {
  return cents >= 0 ? `sobram ${formatBRL(cents)}` : `passa ${formatBRL(-cents)}`;
}

export default function MarketBudgetCard({ summary, monthLabel, carriedCents = 0, historyComplete, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    const reais = parseBudgetInput(value);
    if (reais === null) {
      toast.error('Digite um valor maior que zero.');
      return;
    }
    setSaving(true);
    try {
      await onSave(reais);
      toast.success('Orçamento do mercado salvo.');
      setEditing(false);
      setValue('');
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : 'Não foi possível salvar o orçamento.');
    } finally {
      setSaving(false);
    }
  }

  const form = (
    <div className="flex items-center gap-2">
      <input
        aria-label="Teto do mercado no mês"
        inputMode="decimal"
        placeholder="Ex.: 1.200,00"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="bg-quantum-bg border border-quantum-border rounded-lg px-3 py-1.5 text-sm text-quantum-fg w-36 focus:outline-none focus:ring-1 focus:ring-blue-500/50"
      />
      <button
        onClick={handleSave}
        disabled={saving}
        className="px-3 py-1.5 text-xs bg-quantum-accent hover:bg-quantum-accent/90 disabled:opacity-50 text-[var(--q-on-accent)] rounded-lg font-medium"
      >
        Salvar
      </button>
      {summary && (
        <button onClick={() => setEditing(false)} className="text-xs text-quantum-muted hover:text-quantum-fg">
          Cancelar
        </button>
      )}
    </div>
  );

  if (!summary) {
    return (
      <section data-testid="orcamento-mercado" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
          <Wallet size={16} className="text-blue-400" /> Orçamento do mercado
        </h2>
        <p className="text-xs text-quantum-muted">
          Quanto você quer gastar no mercado em {monthLabel}? Vale o orçamento de {MARKET_BUDGET_CATEGORY}, o mesmo da tela de Orçamentos.
        </p>
        {form}
      </section>
    );
  }

  const usedPct = summary.targetCents > 0
    ? Math.min(100, Math.trunc((summary.spentCents * 100) / summary.targetCents))
    : 100;

  return (
    <section data-testid="orcamento-mercado" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
          <Wallet size={16} className="text-blue-400" /> Orçamento do mercado · {monthLabel}
        </h2>
        {!editing && (
          <button
            onClick={() => { setValue(String(fromCentavos(summary.targetCents - carriedCents)).replace('.', ',')); setEditing(true); }}
            className="-my-3 -mr-3 grid h-11 w-11 place-items-center rounded-lg text-quantum-muted hover:text-quantum-fg"
            aria-label="Mudar o teto do mercado"
          >
            <Pencil size={13} />
          </button>
        )}
      </div>
      {editing ? form : (
        <>
          <div className="flex flex-wrap justify-between gap-x-3 text-sm">
            <span className="text-quantum-muted">{historyComplete ? 'Gasto' : 'Gasto já carregado'} {formatBRL(summary.spentCents)} de {formatBRL(summary.targetCents)}</span>
            {historyComplete && <span className={summary.remainingCents >= 0 ? 'text-quantum-fg font-mono' : 'text-rose-400 font-mono'}>
              {summary.remainingCents >= 0 ? `Sobram ${formatBRL(summary.remainingCents)}` : `Passou ${formatBRL(-summary.remainingCents)}`}
            </span>}
          </div>
          <div className="w-full bg-quantum-bg rounded-full h-2">
            <div className={`${BAR[summary.level]} h-2 rounded-full`} style={{ width: `${usedPct}%` }} />
          </div>
          {carriedCents > 0 && (
            <p className="text-xs text-quantum-muted">O teto inclui {formatBRL(carriedCents)} que sobraram do mês passado.</p>
          )}
          {!historyComplete && (
            <p className="text-xs text-quantum-muted">Quanto sobra aparece quando todos os lançamentos carregarem.</p>
          )}
          {historyComplete && summary.openListsCents > 0 && (
            <p
              data-testid="orcamento-listas"
              className={`text-xs ${summary.afterListsCents < 0 ? 'text-rose-400' : summary.level === 'perto' ? 'text-amber-400' : 'text-quantum-muted'}`}
            >
              Suas listas deste mês somam {formatBRL(summary.openListsCents)}; com elas, {sobraOuPassa(summary.afterListsCents)}.
            </p>
          )}
          {(summary.overdueListsCents > 0 || summary.laterListsCents > 0) && (
            <p data-testid="orcamento-listas-fora" className="text-xs text-quantum-muted">
              Fora desta conta: {[
                summary.overdueListsCents > 0 && `${formatBRL(summary.overdueListsCents)} em listas de meses anteriores ainda abertas`,
                summary.laterListsCents > 0 && `${formatBRL(summary.laterListsCents)} em listas dos próximos meses`,
              ].filter(Boolean).join(' e ')}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
