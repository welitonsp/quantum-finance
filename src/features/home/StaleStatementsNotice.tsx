// Aviso na tela Hoje quando uma conta ou um cartão passa de 7 dias sem
// lançamento novo: os números do mês dependem do extrato em dia. O botão de
// importar fica ao lado, e "Agora não" esconde o aviso até amanhã.
import { useMemo, useState, type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { staleStatements, type StatementSource } from './model/staleStatements';

const DISMISS_KEY = 'qf:extrato-atrasado:adiado-ate';

function readDismissed(): string | null {
  try { return localStorage.getItem(DISMISS_KEY); } catch { return null; }
}

function saveDismissed(todayISO: string): void {
  try { localStorage.setItem(DISMISS_KEY, todayISO); } catch { /* sem armazenamento */ }
}

function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return d && m ? `${d}/${m}` : iso;
}

interface Props {
  transactions: readonly Transaction[];
  sources: readonly StatementSource[];
  todayISO: string;
  /** Só avisa com o histórico inteiro carregado (senão a última data pode estar errada). */
  ready: boolean;
  /** Botão de importar extrato, mostrado ao lado do aviso. */
  importAction?: ReactNode;
}

export function StaleStatementsNotice({ transactions, sources, todayISO, ready, importAction }: Props) {
  const [dismissedOn, setDismissedOn] = useState<string | null>(readDismissed);
  const stale = useMemo(
    () => (ready ? staleStatements(transactions, sources, todayISO) : []),
    [ready, transactions, sources, todayISO],
  );

  if (stale.length === 0 || dismissedOn === todayISO) return null;

  const dismiss = () => {
    saveDismissed(todayISO);
    setDismissedOn(todayISO);
  };

  return (
    <section
      aria-labelledby="extrato-atrasado-titulo"
      data-testid="stale-statements"
      className={`${moduleCard} space-y-3 p-4`}
    >
      <div className="flex items-start gap-3">
        <Clock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        <div className="min-w-0 flex-1">
          <h2 id="extrato-atrasado-titulo" className="text-sm font-semibold text-quantum-fg">
            {stale.length === 1 ? 'Extrato atrasado' : 'Extratos atrasados'}
          </h2>
          <p className="text-xs text-quantum-fgMuted">Os números do mês só ficam certos com os extratos em dia.</p>
        </div>
      </div>

      <ul className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg">
        {stale.map(s => (
          <li key={`${s.kind}-${s.id}`} className="flex items-center justify-between gap-3 px-3 py-2" data-testid="stale-statement-row">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-quantum-fg">{s.name}</p>
              <p className="text-xs text-quantum-fgMuted">
                {s.kind === 'card' ? 'Cartão · última compra' : 'Conta · último lançamento'} em {shortDate(s.lastDate)}
              </p>
            </div>
            <span className="shrink-0 font-mono text-sm font-semibold text-amber-400">há {s.days} dias</span>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        {importAction}
        <button type="button" onClick={dismiss} className={`${moduleSecondaryButton} min-h-11 px-4 text-sm`}>
          Agora não
        </button>
      </div>
    </section>
  );
}
