// MOV03 lote 2: busca no histórico completo, só quando a pessoa pede.
// A lista da tela tem só os lançamentos carregados (e o período escolhido). Com
// um filtro ativo e mais histórico no servidor, este bloco lê o histórico
// inteiro uma vez, aplica o MESMO filtro (sem o período da tela) e mostra o que
// achou. Nada é gravado; os resultados somem quando o filtro muda.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import type { Transaction } from '../../../shared/types/transaction';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionCentavos } from '../../../utils/transactionUtils';
import { totalsText } from './TransactionSummary';
import { amountKind, amountTone } from './amountTone';

export const FULL_HISTORY_SHOWN = 50;

type State =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'done'; results: Transaction[] };

/** Permite que o estado vazio da lista dispare a mesma busca. */
export interface FullHistorySearchHandle {
  run: () => void;
}

interface Props {
  ref?: Ref<FullHistorySearchHandle>;
  /** Lê o histórico inteiro (mesma fonte da exportação completa). */
  loadAll: () => Promise<Transaction[]>;
  /** Mesmo filtro da tela, sem o período. Muda de identidade quando o filtro muda. */
  applyFilter: (all: Transaction[]) => Transaction[];
  onEdit: (tx: Transaction) => void;
  /** Quantos lançamentos a lista tem e quantos o filtro achou neles. */
  loadedCount: number;
  foundHere: number;
}

const dateBR = (d?: string) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');

export function FullHistorySearch({ ref, loadAll, applyFilter, onEdit, loadedCount, foundHere }: Props) {
  const [state, setState] = useState<State>({ status: 'idle' });

  // Cada leitura tem um número; resposta de uma leitura antiga (filtro ou
  // conta trocados no meio) é descartada.
  const request = useRef(0);

  // Filtro ou conta novos: resultado antigo não vale mais.
  useEffect(() => {
    request.current += 1;
    setState({ status: 'idle' });
  }, [applyFilter, loadAll]);
  useEffect(() => () => { request.current += 1; }, []);

  const run = async () => {
    const mine = ++request.current;
    setState({ status: 'loading' });
    try {
      const all = await loadAll();
      if (mine === request.current) setState({ status: 'done', results: applyFilter(all) });
    } catch {
      if (mine === request.current) setState({ status: 'error' });
    }
  };

  const section = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    run: () => {
      section.current?.scrollIntoView?.({ block: 'nearest' });
      if (state.status !== 'loading') void run();
    },
  }));

  if (state.status !== 'done') {
    return (
      <div ref={section} className="flex flex-wrap items-center gap-2 border-b border-quantum-border px-4 py-2 text-xs text-quantum-fgMuted">
        <p role="status" className="min-w-0 flex-1">
          {state.status === 'error'
            ? 'Não consegui ler o histórico completo agora. Tente de novo.'
            : foundHere === 0
              ? `Nada encontrado nos ${loadedCount} lançamentos carregados. Há mais histórico salvo.`
              : `O filtro olhou só os ${loadedCount} lançamentos carregados. Há mais histórico salvo.`}
        </p>
        <button
          type="button"
          onClick={() => { void run(); }}
          disabled={state.status === 'loading'}
          className="min-h-11 rounded-lg border border-quantum-accent/40 px-3 py-1.5 text-xs font-medium text-quantum-fg hover:bg-quantum-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent disabled:cursor-wait disabled:opacity-60"
        >
          {state.status === 'loading' ? 'Procurando no histórico…' : 'Procurar em todo o histórico'}
        </button>
      </div>
    );
  }

  const { results } = state;
  const shown = results.slice(0, FULL_HISTORY_SHOWN);
  return (
    <section ref={section} aria-label="Resultado em todo o histórico" className="border-b border-quantum-border px-4 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="min-w-0 flex-1 font-medium text-quantum-fg">
          {results.length === 0
            ? 'Nenhum lançamento com este filtro em todo o histórico.'
            : results.length === 1
              ? 'Em todo o histórico: 1 lançamento com este filtro.'
              : `Em todo o histórico: ${results.length} lançamentos com este filtro.`}
        </p>
        {results.length > 0 && (
          <p className="order-last basis-full text-sm font-medium text-quantum-fg">{totalsText(results)}</p>
        )}
        <button
          type="button"
          onClick={() => setState({ status: 'idle' })}
          className="min-h-11 rounded-lg px-3 py-1.5 text-quantum-fgMuted hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
        >
          Fechar
        </button>
      </div>
      {shown.length > 0 && (
        <ul className="mt-2 divide-y divide-quantum-border rounded-xl border border-quantum-border">
          {shown.map(tx => {
            const cents = getTransactionCentavos(tx);
            return (
              <li key={tx.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="w-20 shrink-0 tabular-nums text-quantum-fgMuted">{dateBR(tx.date)}</span>
                <span className="min-w-0 flex-1 truncate text-quantum-fg">{tx.description || 'Sem descrição'}</span>
                {cents === null ? (
                  <span className="shrink-0 tabular-nums text-quantum-fgMuted">—</span>
                ) : (
                  <span data-amount-kind={amountKind(tx.type)} className={`shrink-0 font-semibold tabular-nums ${amountTone(tx.type).className}`}>
                    <span className="sr-only">{amountTone(tx.type).srLabel} </span>
                    {amountTone(tx.type).sign}{formatCurrency(Math.abs(cents), { cents: true })}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onEdit(tx)}
                  aria-label={`Abrir ${tx.description || 'lançamento'} de ${dateBR(tx.date)}`}
                  className="min-h-11 min-w-11 rounded-lg px-2 text-quantum-accent hover:bg-quantum-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
                >
                  Abrir
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {results.length > shown.length && (
        <p className="mt-2 text-quantum-fgMuted">
          {`Mostrando os primeiros ${shown.length}, na ordem da lista. Use Exportar CSV com o histórico completo para ver todos.`}
        </p>
      )}
    </section>
  );
}
