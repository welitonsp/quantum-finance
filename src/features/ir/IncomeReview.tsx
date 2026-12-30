import type { DocumentReview } from './tax/reconcileIncome';
import DocumentComparison from './DocumentComparison';
import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { AmbiguousIncomeSignError, parseIncomeFiles } from './tax/goIncome';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';

export default function IncomeReview({ payroll, onReview, revision }: {
  payroll: PayrollTaxPrefill | undefined;
  onReview?: (review: DocumentReview | null) => void;
  revision?: number;
}) {
  const [rows, setRows] = useState<ReturnType<typeof parseIncomeFiles>>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function read(files: File[]) {
    if (!files.length || busy) return;
    onReview?.(null);
    setRows([]);
    setError('');
    if (files.length > 5 || files.some(file => file.size > 2 * 1024 * 1024)) {
      setError('Selecione até cinco PDFs de até 2 MB cada.');
      return;
    }
    setBusy(true);
    try {
      const { readRhnetCells } = await import('../remuneracao/readRhnetPayslip');
      const texts = [];
      for (const file of files) {
        const pages = await readRhnetCells(file);
        texts.push(pages.flat().map(cell => cell.text).join(' '));
      }
      setRows(parseIncomeFiles(texts));
    } catch (error) {
      if (error instanceof AmbiguousIncomeSignError) {
        setError('Há um sinal antes de um valor. Confira no PDF original se ele indica um valor negativo ou apenas separa o texto. Nenhum informe deste lote foi importado.');
        return;
      }
      setError('Confira os PDFs originais de Goiás, sem senha, da mesma pessoa e fonte, com um informe por ano. Tente um arquivo por vez.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <details id="go-income-review" className="scroll-mt-24 rounded-xl border border-quantum-border px-4 text-sm text-quantum-fg">
      <summary className="cursor-pointer py-4 font-medium">Conferir informes de rendimentos de Goiás</summary>
      <div className="space-y-3 pb-4">
        <p>Até cinco PDFs do mesmo titular e fonte, um por ano. Leitura local e temporária. A conferência avisa o consultor sobre diferenças sem substituir valores na simulação.</p>
        <label className="block">Selecionar informes
          <input className="mt-1 block min-h-11 w-full text-sm" type="file" multiple accept="application/pdf,.pdf"
            disabled={busy} onChange={e => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void read(files);
            }} />
        </label>
        {busy && <p role="status">Lendo informes no dispositivo…</p>}
        {error && <p role="alert">{error}</p>}
        {rows.length > 0 && <button type="button" className="min-h-11 text-quantum-accent" onClick={() => { setRows([]); onReview?.(null); }}>Limpar conferência</button>}
        {rows.map(row => {
          const figures: [string, number][] = [
            ['Tributáveis com férias', row.taxable],
            ['Previdência oficial', row.official],
            ['IRRF anual sem 13º', row.withheld],
            ['Previdência complementar e Fapi', row.privatePension],
            ['Pensão alimentícia', row.alimony],
            ['Diárias e ajudas de custo · isentas no informe', row.allowances],
            ['Demais isentos', row.otherExempt],
            ['13º líquido · exclusivo', row.netBonus],
            ['IRRF do 13º', row.bonusWithheld],
          ];
          if (row.healthTotal !== null) figures.push(['IPASGO no informe', row.healthTotal]);
          return (
            <details key={row.year} className="border-t border-quantum-border">
              <summary className="cursor-pointer py-3 font-medium">Ano {row.year} · Exercício {row.exercise} · IRRF anual {formatBRL(row.withheld)}</summary>
              {row.privatePension > 0 && (
                <p className="py-2 text-quantum-fgMuted">
                  Previdência complementar e Fapi aparecem em um único total. Se houver patrocínio, confira no extrato do plano
                  quanto você pagou e quanto o patrocinador pagou, mesmo que o total coincida com a ficha.
                </p>
              )}
              <DocumentComparison key={revision} row={row} payroll={payroll} onReview={onReview} />
              <div className="space-y-2 py-3">
                {figures.map(([label, value]) => (
                  <div key={label}>
                    <div className="flex flex-wrap justify-between gap-1"><span>{label}</span><span>{formatBRL(value)}</span></div>
                  </div>
                ))}
              </div>
              {row.health.map(plan => <p key={plan.id}>IPASGO · CNPJ {plan.id} · {formatBRL(plan.cents)}</p>)}
              {row.healthTotal === null && <p>{row.portal ? 'IPASGO pendente. Consulte o Portal do Beneficiário.' : 'Sem valor de IPASGO identificado.'}</p>}
              <p className="py-2 text-quantum-fgMuted">Confira o demonstrativo por beneficiário e os reembolsos. Não some novamente o plano descontado em folha.</p>
              {row.hasRra && <p>Há valores no quadro de rendimentos acumulados. Confira o quadro 6 separadamente.</p>}
            </details>
          );
        })}
      </div>
    </details>
  );
}
