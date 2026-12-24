import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import { parseHousingLoanFiles, type HousingLoanYear } from './tax/housingLoan';

const MAX_FILES = 10;
const MANUAL_URL = 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/patrimonio/dividas-e-onus-reais';

/** Lê o extrato anual do financiamento e diz onde cada número entra na declaração. Só na tela, sem gravar. */
export default function HousingLoanReview() {
  const [rows, setRows] = useState<HousingLoanYear[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function read(files: File[]) {
    if (!files.length || busy) return;
    setRows([]);
    setError('');
    if (files.length > MAX_FILES || files.some(file => file.size > 2 * 1024 * 1024)) {
      setError(`Selecione até ${MAX_FILES} PDFs de até 2 MB cada.`);
      return;
    }
    setBusy(true);
    try {
      const { readRhnetCells } = await import('../remuneracao/readRhnetPayslip');
      const documents = [];
      for (const file of files) {
        const pages = await readRhnetCells(file);
        // Páginas empilhadas, para uma linha nunca casar com a de outra página.
        documents.push(pages.flatMap((page, i) => page.map(cell => ({ ...cell, y: cell.y - i * 10_000 }))));
      }
      setRows(parseHousingLoanFiles(documents));
    } catch {
      setError('Não reconheci o documento. Use o PDF original «Extrato do Imposto de Renda» da Caixa, um por ano, do mesmo contrato.');
    } finally {
      setBusy(false);
    }
  }
  const [latest] = rows;

  return (
    <details className="rounded-xl border border-quantum-border px-4 text-sm text-quantum-fg">
      <summary className="cursor-pointer py-4 font-medium">Declarar o financiamento da casa</summary>
      <div className="space-y-3 pb-4">
        <p>Escolha o «Extrato do Imposto de Renda» da Caixa, um PDF por ano. A leitura acontece no aparelho e nada é gravado.</p>
        <label className="block">Selecionar extratos do financiamento
          <input className="mt-1 block min-h-11 w-full text-sm" type="file" multiple accept="application/pdf,.pdf"
            disabled={busy} onChange={e => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              void read(files);
            }} />
        </label>
        {busy && <p role="status">Lendo extratos no dispositivo…</p>}
        {error && <p role="alert">{error}</p>}
        {latest && <>
          <HowToDeclare key={latest.year} row={latest} />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {rows.map(row => (
              <section key={row.year} aria-label={`Ano ${row.year}`} className="rounded-lg border border-quantum-border p-3">
                <h4 className="font-semibold">Ano {row.year} · declaração de {row.exercise}</h4>
                <dl className="mt-2 space-y-1">
                  {([['Pago no ano', row.paidCents], ['Abateu a dívida', row.principalCents], ['Juros e correção', row.interestCents],
                    ['Seguro, fundo e taxas', row.otherCents], ['Saldo em 31/12', row.balanceCents]] as const).map(([label, value]) => (
                    <div key={label} className="flex flex-wrap justify-between gap-x-3">
                      <dt className="text-quantum-fgMuted">{label}</dt><dd className="tabular-nums">{formatBRL(value)}</dd>
                    </div>
                  ))}
                </dl>
                {!row.consistent && <p className="mt-2 text-xs text-[var(--q-badge-warning-fg)]">As partes não somam o total pago. Confira no extrato.</p>}
                {row.overdueCents > 0 && <p className="mt-2 text-xs text-[var(--q-badge-warning-fg)]">Havia {formatBRL(row.overdueCents)} em atraso em 31/12.</p>}
              </section>
            ))}
          </div>
          <button type="button" className="min-h-11 text-quantum-accent" onClick={() => setRows([])}>Limpar extratos</button>
        </>}
      </div>
    </details>
  );
}

function HowToDeclare({ row }: { row: HousingLoanYear }) {
  const [previous, setPrevious] = useState('');
  const base = previous.trim() ? parseBRLToCents(previous) : undefined;
  return (
    <section aria-label="Como declarar" className="space-y-3 rounded-lg border border-quantum-accent p-3">
      <h4 className="font-semibold">Como declarar em {row.exercise}</h4>
      <ol className="list-decimal space-y-2 pl-5">
        <li>Na ficha <strong>Bens e Direitos</strong>, abra a casa e some <strong>{formatBRL(row.paidCents)}</strong>, o total pago em {row.year}. Se o programa pedir um evento, use «Acréscimo de Pagamentos de Financiamento ou Parcela», com data de 31/12/{row.year}.</li>
        <li>Não coloque o saldo de {formatBRL(row.balanceCents)} em <strong>Dívidas e Ônus Reais</strong>. Financiamento em que a casa é a garantia fica só em Bens e Direitos.</li>
        <li>As parcelas e os juros não são dedução e não entram em Pagamentos Efetuados.</li>
      </ol>
      <label className="block max-w-md">Valor da casa em 31/12/{row.year - 1}, na sua última declaração (R$)
        <input
          className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2"
          inputMode="decimal" autoComplete="off" placeholder="0,00" value={previous} onChange={e => setPrevious(e.target.value)}
        />
      </label>
      {base === null && <p role="alert">Confira o valor digitado.</p>}
      {typeof base === 'number' && <p role="status">Situação em 31/12/{row.year}: <strong>{formatBRL(base + row.paidCents)}</strong>, se não houve outra mudança no imóvel, como reforma ou uso do FGTS.</p>}
      <p className="text-xs text-quantum-fgMuted">
        A casa fica pelo que você já pagou, com entrada, FGTS, parcelas e juros, nunca pelo preço de mercado.{' '}
        <a className="underline" href={MANUAL_URL} target="_blank" rel="noreferrer noopener">Manual da Receita</a>. Não substitui um contador.
      </p>
    </section>
  );
}
