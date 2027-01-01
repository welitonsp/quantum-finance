import { useMemo, useState } from 'react';
import { ChevronRight, History, TrendingUp } from 'lucide-react';
import type { AIDecision } from '../../hooks/useDecisions';
import { useAllTransactions } from '../../hooks/useAllTransactions';
import { useBudgets } from '../../hooks/useBudgets';
import { useCreditCards } from '../../hooks/useCreditCards';
import { useDebts } from '../../hooks/useDebts';
import { useGoals } from '../../hooks/useGoals';
import { markInvoicesWithoutDetail } from '../../lib/invoiceDetail';
import { commitmentScore, listCommitments, verifyDecision, type CommitmentData, type CommitmentResult } from '../../lib/commitments';
import { todayLocalISO } from '../../shared/lib/txDate';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import AIJournalDrawer from './AIJournalDrawer';
import { RESULT_CONFIG, getKindLabel } from './decisionHelpers';

export interface VerifiedDecision { decision: AIDecision; result: CommitmentResult }

const FIRST = 6;

function ResultRow({ label, detail, result }: { label: string; detail: string; result: CommitmentResult }) {
  const cfg = RESULT_CONFIG[result.status];
  const Icon = cfg.icon;
  return (
    <li className="flex items-start gap-3 border-t border-quantum-border/60 py-2.5">
      <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${cfg.cls}`} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm text-quantum-fg">{label} <span className="text-xs text-quantum-fgMuted">· {detail}</span></p>
        <p className="text-xs text-quantum-fgMuted">{result.text}</p>
      </div>
      <span className="shrink-0 text-xs font-semibold text-quantum-fg">{cfg.label}</span>
    </li>
  );
}

/** Copiloto que Cumpre: o combinado (limites, metas e ações confirmadas) ao lado do resultado. Só lê. */
export default function DecisionDiary({ uid, decisions, loading }: { uid: string; decisions: AIDecision[]; loading: boolean }) {
  const history = useAllTransactions(uid);
  const { cards, loading: loadingCards, readyForEstimates: cardsReady } = useCreditCards(uid);
  const { goals, loading: loadingGoals } = useGoals(uid);
  const { debts, loading: loadingDebts, error: debtsError, readyForEstimates: debtsReady } = useDebts(uid);
  const transactions = useMemo(() => markInvoicesWithoutDetail(history.transactions, cards), [history.transactions, cards]);
  const historyComplete = !history.loading && !history.error && !loadingCards && cardsReady !== false;
  const { budgets, loading: loadingBudgets, coverage: budgetCoverage } = useBudgets(uid, transactions, { historyComplete, includeInsights: false });
  const [showJournal, setShowJournal] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const pending = loading || history.loading || loadingCards || loadingGoals || loadingDebts || loadingBudgets || budgetCoverage === 'loading';
  const sourceNotice = history.error ? 'Não foi possível conferir os lançamentos.'
    : budgetCoverage === 'unavailable' ? 'Não foi possível conferir os orçamentos.'
      : (!loadingCards && cardsReady === false) || (!loadingDebts && (debtsError || debtsReady === false))
        ? 'Não foi possível conferir cartões ou dívidas.' : null;
  const complete = historyComplete && !pending && !sourceNotice;
  const data = useMemo<CommitmentData>(() => ({
    todayISO: todayLocalISO(), complete, transactions, budgets, goals, debts,
  }), [complete, transactions, budgets, goals, debts]);
  const commitments = useMemo(() => listCommitments(data), [data]);
  const verified = useMemo<VerifiedDecision[]>(
    () => decisions.map(decision => ({
      decision,
      result: sourceNotice && decision.userDecision === 'confirmed' && decision.outcomeStatus === 'applied' && decision.resultId
        ? { status: 'sem-prova' as const, text: sourceNotice } : verifyDecision(decision, data),
    })), [decisions, data, sourceNotice],
  );
  const score = commitmentScore(commitments);

  return (
    <section aria-labelledby="decisions-heading" data-testid="combinado-e-resultado">
      <div className="mb-4 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-quantum-fgMuted" />
        <h2 id="decisions-heading" className="text-sm font-semibold text-quantum-fgMuted">Combinado e resultado</h2>
      </div>
      <div className={`${moduleCard} space-y-5 p-5`}>
        {history.error && (
          <p className="text-sm text-quantum-red" role="alert">
            Não foi possível ler seus lançamentos.{' '}
            <button type="button" onClick={history.reload} className="min-h-11 font-semibold underline">Tentar de novo</button>
          </p>
        )}
        <div>
          <h3 className="text-sm font-semibold text-quantum-fg">Seus limites e metas</h3>
          <p className="text-xs text-quantum-fgMuted" role="status">
            {sourceNotice ?? (pending ? 'Conferindo com os seus lançamentos…'
              : score.closed > 0 ? `${score.kept} de ${score.closed} já encerrados foram cumpridos.`
              : commitments.length > 0 ? 'Nenhum encerrado ainda.'
              : 'Crie um limite por categoria ou uma meta com prazo em Planejamento para acompanhar aqui.')}
          </p>
          {complete && commitments.length > 0 && (
            <ul className="mt-2 grid gap-x-8 lg:grid-cols-2">
              {commitments.slice(0, showAll ? undefined : FIRST).map(c => <ResultRow key={c.id} label={c.label} detail={c.when} result={c} />)}
            </ul>
          )}
          {complete && commitments.length > FIRST && (
            <button type="button" aria-expanded={showAll} onClick={() => setShowAll(v => !v)} className="min-h-11 text-sm font-semibold text-quantum-accent">
              {showAll ? 'Mostrar menos' : `Ver os ${commitments.length}`}
            </button>
          )}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-quantum-fg">Ações confirmadas com a IA</h3>
              <p className="text-xs text-quantum-fgMuted">
                {loading ? 'Carregando…' : decisions.length === 0
                  ? 'Quando você confirmar uma ação sugerida pela IA, ela aparece aqui com o resultado.'
                  : 'O que você confirmou, comparado com o que está gravado hoje.'}
              </p>
            </div>
            <button type="button" onClick={() => setShowJournal(true)}
              className="flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-quantum-border bg-quantum-bgSecondary px-4 py-2 text-xs font-semibold text-quantum-fg transition-colors hover:border-quantum-accent/40">
              <History className="h-3.5 w-3.5" /> Ver diário completo <ChevronRight className="h-3.5 w-3.5 text-quantum-fgMuted" />
            </button>
          </div>
          {!pending && verified.length > 0 && (
            <ul className="mt-2 grid gap-x-8 lg:grid-cols-2">
              {verified.slice(0, FIRST).map(({ decision, result }) => (
                <ResultRow key={decision.id} label={getKindLabel(decision.proposedAction.kind, decision.intent)}
                  detail={decision.createdAt?.toLocaleDateString('pt-BR') ?? 'sem data'} result={result} />
              ))}
            </ul>
          )}
        </div>
      </div>
      <AIJournalDrawer items={verified} loading={pending} unavailable={!!sourceNotice} open={showJournal} onClose={() => setShowJournal(false)} />
    </section>
  );
}
