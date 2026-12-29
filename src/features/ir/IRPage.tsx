import SourceReadings from './SourceReadings';
import HousingLoanReview from './HousingLoanReview';
import IncomeReview from './IncomeReview';
import {
  ModuleEmpty, SummaryTile, SummaryTiles, moduleCard, modulePrimaryButton,
} from '../../shared/components/ui/ModuleLayout';
import { lazy, Suspense, useEffect, useRef, useState, useMemo } from 'react';
import {
  FileText, ArrowLeft, Download, TrendingUp, TrendingDown, Minus,
  AlertCircle, ChevronDown, ChevronUp, Info,
} from 'lucide-react';
import { useAllTransactions } from '../../hooks/useAllTransactions';
import { gerarInformeIR, anosDisponiveis, exportarInformeCSV, classeLabel } from '../../lib/irEngine';
import { formatBRL } from '../../shared/types/money';
import { formatPercent } from '../../utils/formatters';
import type { IRGanhoCapital, IRRendimento } from '../../lib/irEngine';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';
import { clearPayrollPrefill, peekPayrollPrefill } from './tax/payrollHandoff';

const PayrollReview = lazy(() => import('./PayrollReview'));

type ImportState =
  | { type: 'loading' }
  | { type: 'error'; message: string }
  | { type: 'review'; payroll: import('../remuneracao/parseRhnetAnnual').AnnualPayroll };

interface Props {
  uid: string;
}

export default function IRPage({ uid }: Props) {
  // Histórico inteiro: o preço médio depende de compras de anos anteriores.
  const { transactions, loading, error, reload } = useAllTransactions(uid);
  const [anoSelecionado, setAnoSelecionado] = useState<number>(() => new Date().getFullYear() - 1);
  const [showGanhos, setShowGanhos] = useState(false);
  const [report, setReport] = useState(false);
  const [sheet, setSheet] = useState<ImportState | null>(null);
  const request = useRef(0);
  const [revision, setRevision] = useState(0);
  const top = useRef<HTMLDivElement>(null);

  function returnToForm() {
    request.current++;
    setSheet(null);
    setReport(false);
    top.current?.focus();
    top.current?.scrollIntoView?.({ block: 'start' });
  }

  async function importSheet(file: File, year: number) {
    const current = ++request.current;
    setSheet({ type: 'loading' });
    try {
      const { readRhnetDocument } = await import('../remuneracao/readRhnetPayslip');
      const doc = await readRhnetDocument(file);
      if (current !== request.current) return;
      if (doc.kind !== 'annual') {
        setSheet({ type: 'error', message: 'Este é um contracheque mensal. Selecione a ficha financeira anual do RHNet.' });
      } else if (Number(doc.preview.year) !== year) {
        setSheet({ type: 'error', message: `A ficha é de ${doc.preview.year}. Selecione esse ano na simulação ou escolha a ficha de ${year}.` });
      } else {
        setSheet({ type: 'review', payroll: doc.preview });
      }
    } catch {
      if (current === request.current) setSheet({ type: 'error', message: 'Não foi possível ler a ficha. Use o PDF anual original do RHNet, com até 2 MB.' });
    }
  }
  // Valores vindos da ficha anual da Remuneração (uso único, só em memória).
  const [payrollPrefill, setPayrollPrefill] = useState(() => peekPayrollPrefill(uid));
  useEffect(() => clearPayrollPrefill(), []);

  const anos = useMemo(() => [...new Set([anoSelecionado, ...anosDisponiveis(transactions)])].sort((a, b) => b - a), [transactions, anoSelecionado]);
  const informe = useMemo(
    () => gerarInformeIR(transactions, anoSelecionado),
    [transactions, anoSelecionado],
  );

  function handleExport() {
    const csv = exportarInformeCSV(informe);
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `informe-ir-${anoSelecionado}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const temDados = informe.rendimentos.length > 0 || informe.ganhoCapital.length > 0;

  return (
    <div ref={top} tabIndex={-1} className="w-full min-w-0 scroll-mt-24">
      <h1 className="mb-3 text-2xl font-semibold text-quantum-fg max-sm:sr-only">Imposto de Renda</h1>
      {sheet && (
        <section aria-label="Importação da ficha anual" className="min-w-0 space-y-3 text-quantum-fg">
          <button type="button" onClick={returnToForm} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-quantum-accent">
            <ArrowLeft size={18} aria-hidden="true" /> Cancelar importação
          </button>
          {sheet.type === 'loading' && <p role="status">Lendo o PDF neste aparelho…</p>}
          {sheet.type === 'error' && <p role="alert">{sheet.message}</p>}
          {sheet.type === 'review' && (
            <Suspense fallback={<p role="status">Preparando a conferência…</p>}>
              <PayrollReview payroll={sheet.payroll} onApply={next => {
                setPayrollPrefill(next);
                setRevision(n => n + 1);
                returnToForm();
              }} />
            </Suspense>
          )}
        </section>
      )}
      <div id="ir-planning" className="space-y-4" hidden={report || !!sheet}>
        <AnnualAdjustmentPanel key={revision}
          syncDependents history={{ transactions, loading, error, reload }} uid={uid}
          onReport={() => setReport(true)} onImport={importSheet}
          {...(payrollPrefill ? { prefill: payrollPrefill } : {})} />
        <section aria-label="Conferências complementares" className="space-y-2 pt-2">
          <h2 className="text-base font-semibold text-quantum-fg">Conferências complementares</h2>
          <IncomeReview payroll={payrollPrefill ?? undefined} />
          <HousingLoanReview />
          <SourceReadings />
        </section>
      </div>

      <section id="ir-report" aria-labelledby="informe-ir-titulo" hidden={!report} className="min-w-0 space-y-4">
        <button type="button" onClick={returnToForm} aria-controls="ir-planning" className="flex min-h-11 items-center gap-2 text-sm font-semibold text-quantum-accent">
          <ArrowLeft size={18} aria-hidden="true" /> Voltar à simulação anual
        </button>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="informe-ir-titulo" className="text-lg font-semibold text-quantum-fg">Informe de movimentações</h2>
            <p className="mt-1 text-sm text-quantum-fgMuted">Este recorte não muda o ano da simulação anual.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-medium text-quantum-fgMuted">
              Ano-calendário do informe
              <select
                value={anoSelecionado}
                onChange={(e) => setAnoSelecionado(Number(e.target.value))}
                className="mt-1 block min-h-11 rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-quantum-accent"
              >
                {anos.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
            </label>
            {temDados && !loading && !error && (
              <button type="button" onClick={handleExport} className={`${modulePrimaryButton} min-h-11`}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Exportar CSV
              </button>
            )}
          </div>
        </header>

        <details className={`${moduleCard} px-4 text-sm text-quantum-fgMuted`}>
          <summary className="min-h-11 cursor-pointer py-3 font-medium text-quantum-fg">
            Como interpretar este informe
          </summary>
          <div className="flex items-start gap-2 pb-3">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>O informe é uma estimativa com base nas movimentações registradas. Para conferir os valores, use os comprovantes e os canais oficiais da Receita antes de emitir ou pagar DARF. A apuração usa o preço médio, inclusive de compras em anos anteriores.</p>
          </div>
        </details>

        {loading ? (
          <div role="status" className="space-y-2 py-8 text-center text-sm text-quantum-fgMuted">
            <div aria-hidden="true" className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-blue-500/30 border-t-blue-500" />
            <p>Carregando todo o seu histórico de lançamentos…</p>
          </div>
        ) : error ? (
          <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center text-sm text-[var(--q-badge-danger-fg)] bg-quantum-redDim border border-quantum-red/20 rounded-xl">
            <p>Não foi possível carregar o histórico. O informe não foi calculado para não sair incompleto.</p>
            <button
              type="button"
              onClick={reload}
              className="px-4 py-2 min-h-[44px] bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 transition-colors"
            >
              Tentar de novo
            </button>
          </div>
        ) : !temDados ? (
          <EmptyState ano={anoSelecionado} />
        ) : (
          <>
            {/* Cards de resumo */}
            <SummaryTiles columns={3} testId="ir-resumo">
              <SummaryTile label="Total Tributável" value={formatBRL(informe.totalTributavelCents)} tone="blue" mono />
              <SummaryTile
                label="Isento e exclusivo"
                value={formatBRL(informe.totalIsentoCents + informe.totalExclusivaCents)}
                tone="green"
                mono
                hint={`Isento ${formatBRL(informe.totalIsentoCents)} · exclusivo ${formatBRL(informe.totalExclusivaCents)}`}
              />
              <SummaryTile
                label="DARFs estimadas no ano"
                value={formatBRL(informe.totalIRDevidoCents)}
                tone={informe.totalIRDevidoCents > 0 ? 'red' : 'default'}
                mono
                wideOnMobile
                {...(informe.totalIRDevidoCents > 0
                  ? { hint: `Alíquota média sobre ganhos ${formatPercent(informe.aliquotaEfetiva * 100, 1)}` }
                  : {})}
              />
            </SummaryTiles>

            {/* Rendimentos */}
            {informe.rendimentos.length > 0 && (
              <section aria-labelledby="rendimentos-titulo">
                <h2 id="rendimentos-titulo" className="text-base font-semibold text-quantum-fg mb-3">
                  Rendimentos por Categoria
                </h2>
                <div className={`${moduleCard} overflow-hidden divide-y divide-quantum-border`}>
                  {informe.rendimentos.map((r) => (
                    <RendimentoRow key={r.category} rendimento={r} />
                  ))}
                </div>
              </section>
            )}

            {/* Ganhos de Capital */}
            {informe.ganhoCapital.length > 0 && (
              <section aria-labelledby="ganhos-titulo">
                <button
                  id="ganhos-titulo"
                  className="flex items-center gap-2 text-base font-semibold text-quantum-fg mb-3 w-full text-left"
                  onClick={() => setShowGanhos((v) => !v)}
                  aria-expanded={showGanhos}
                >
                  <span>Ganhos de Capital ({informe.ganhoCapital.length} apuraç{informe.ganhoCapital.length > 1 ? 'ões' : 'ão'} mensa{informe.ganhoCapital.length > 1 ? 'is' : 'l'})</span>
                  {showGanhos ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showGanhos && (
                  <div className={`${moduleCard} overflow-x-auto`}>
                    <table className="w-full text-sm">
                      <thead className="bg-quantum-bgSecondary text-quantum-fgMuted text-xs">
                        <tr>
                          <th className="text-left px-4 py-3">Mês</th>
                          <th className="text-left px-4 py-3">Ativo</th>
                          <th className="text-right px-4 py-3">Custo</th>
                          <th className="text-right px-4 py-3">Venda</th>
                          <th className="text-right px-4 py-3">Ganho Líq.</th>
                          <th className="text-right px-4 py-3">IR Est.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-quantum-border">
                        {informe.ganhoCapital.map((g) => (
                          <GanhoCapitalRow key={`${g.competencia}|${g.assetClass}|${g.assetDescription}`} ganho={g} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* DARFs */}
            {informe.darfs.length > 0 && (
              <section aria-labelledby="darfs-titulo">
                <h2 id="darfs-titulo" className="text-base font-semibold text-quantum-fg mb-3">DARFs estimadas</h2>
                <div className={`${moduleCard} overflow-x-auto`}>
                  <table className="w-full text-sm">
                    <thead className="bg-quantum-bgSecondary text-quantum-fgMuted text-xs">
                      <tr>
                        <th className="text-left px-4 py-3">Mês</th>
                        <th className="text-left px-4 py-3">Código</th>
                        <th className="text-right px-4 py-3">Valor</th>
                        <th className="text-right px-4 py-3">Vencimento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-quantum-border">
                      {informe.darfs.map((d) => (
                        <tr key={`${d.competencia}|${d.codigo}`}>
                          <td className="px-4 py-3 text-quantum-fg">{mesBR(d.competencia)}</td>
                          <td className="px-4 py-3 text-quantum-fgMuted">{d.codigo} {d.codigo === '6015' ? '(bolsa)' : '(ganho de capital)'}</td>
                          <td className="px-4 py-3 text-right font-semibold text-quantum-fg">{formatBRL(d.valorCents)}</td>
                          <td className="px-4 py-3 text-right text-quantum-fgMuted">{dataBR(d.vencimento)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Dica de tags */}
            <div className="flex gap-2 p-3 bg-quantum-accentDim border border-quantum-accent/20 rounded-lg text-xs text-quantum-accent">
              <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <p>
                Para apurar ganhos de capital, use as tags <strong>compra-ativo</strong> e <strong>venda-ativo</strong>.
                Opcionais: <strong>ativo:PETR4</strong> (nome do ativo), <strong>qtd:100</strong> (quantidade, para venda parcial),
                e a classe <strong>acao</strong>, <strong>day-trade</strong>, <strong>fii</strong> ou <strong>cripto</strong>
                (sem classe = outros bens). Rendimentos isentos: categoria Reembolso, Estorno, Presente… ou tag <strong>isento</strong>.
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ──────────────────────────────────────────────
// Sub-componentes
// ──────────────────────────────────────────────

function RendimentoRow({ rendimento }: { rendimento: IRRendimento }) {
  return (
    <div className="flex items-center justify-between px-4 py-3 hover:bg-quantum-cardHover transition-colors">
      <div>
        <p className="text-sm font-medium text-quantum-fg">{rendimento.label}</p>
        <p className="text-xs text-quantum-fgMuted mt-0.5">{rendimento.transactionCount} transaç{rendimento.transactionCount === 1 ? 'ão' : 'ões'}</p>
      </div>
      <span className="text-sm font-semibold text-quantum-fg">
        {formatBRL(rendimento.totalCents)}
      </span>
    </div>
  );
}

function GanhoCapitalRow({ ganho }: { ganho: IRGanhoCapital }) {
  const isPositive = ganho.gainCents > 0;
  const isNegative = ganho.gainCents < 0;
  const GainIcon = isPositive ? TrendingUp : isNegative ? TrendingDown : Minus;
  const gainColor = isPositive ? 'text-[var(--q-badge-danger-fg)]' : isNegative ? 'text-quantum-accent' : 'text-quantum-fgMuted';

  return (
    <tr className="hover:bg-quantum-cardHover transition-colors">
      <td className="px-4 py-3 text-quantum-fgMuted whitespace-nowrap">{mesBR(ganho.competencia)}</td>
      <td className="px-4 py-3 font-medium text-quantum-fg">
        <span className="">{ganho.assetDescription}</span>
        <span className="block text-xs text-quantum-fgMuted">{classeLabel(ganho.assetClass)}</span>
      </td>
      <td className="px-4 py-3 text-right text-quantum-fgMuted">{formatBRL(ganho.costCents)}</td>
      <td className="px-4 py-3 text-right text-quantum-fgMuted">{formatBRL(ganho.revenueCents)}</td>
      <td className={`px-4 py-3 text-right font-medium flex items-center justify-end gap-1 ${gainColor}`}>
        <GainIcon className="w-3.5 h-3.5" />
        {formatBRL(Math.abs(ganho.gainCents))}
      </td>
      <td className="px-4 py-3 text-right font-semibold text-quantum-fg">
        {ganho.isento ? <span className="text-quantum-accent">Isento</span> : ganho.irDevidoCents > 0 ? formatBRL(ganho.irDevidoCents) : '—'}
      </td>
    </tr>
  );
}

/** YYYY-MM → MM/AAAA. */
function mesBR(competencia: string): string {
  const [y, m] = competencia.split('-');
  return `${m}/${y}`;
}

/** YYYY-MM-DD → DD/MM/AAAA. */
function dataBR(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function EmptyState({ ano }: { ano: number }) {
  return (
    <ModuleEmpty
      icon={FileText}
      message={`Nenhum rendimento encontrado para ${ano}`}
      hint="Registre transações de entrada com categorias Salário, Freelance ou Investimento para visualizar o informe."
    />
  );
}
