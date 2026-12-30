import { useLayoutEffect, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { payerLabel, type PayerIncome, type PayerTotals } from './tax/payers';
import {
  addStatement, compareStatement, IncomeStatementError, parseIncomeStatement, suggestTarget, type IncomeStatement,
} from './tax/incomeStatement';

const MAX_FILES_PER_BATCH = 20;
const MAX_BYTES = 2 * 1024 * 1024;

interface Item { statement: IncomeStatement; target: number }

/** Lê o informe de cada fonte, compara com os valores da tela e só preenche quando a pessoa pede. */
export default function IncomeStatements({ year, payers, canAdd, onUse }: {
  year: number;
  payers: readonly PayerIncome[];
  canAdd: boolean;
  /** Fonte da tela (índice) que recebe os valores; -1 cria uma. */
  onUse: (target: number, values: PayerTotals) => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  const fileInput = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    pendingFocus.current?.focus();
    pendingFocus.current = null;
  });

  async function read(files: File[]) {
    if (!files.length || busy) return;
    setBusy(true);
    setErrors([]);
    const next = [...items];
    const problems: string[] = [];
    const { readRhnetCells } = await import('../remuneracao/readRhnetPayslip');
    if (files.length > MAX_FILES_PER_BATCH) {
      problems.push(`Limite de ${MAX_FILES_PER_BATCH} arquivos por seleção. Os arquivos a partir do ${MAX_FILES_PER_BATCH + 1}º ficaram de fora. Selecione esses arquivos em outro lote.`);
    }
    for (const file of files.slice(0, MAX_FILES_PER_BATCH)) {
      try {
        if (file.size > MAX_BYTES) throw new IncomeStatementError('O PDF passa de 2 MB.');
        const statement = parseIncomeStatement(await readRhnetCells(file));
        addStatement(next.map(item => item.statement), statement, year);
        const taken = new Set(next.map(item => item.target).filter(target => target >= 0));
        next.push({ statement, target: suggestTarget(statement, payers.map(totalsOf), taken) });
      } catch (error) {
        problems.push(`${file.name}: ${error instanceof IncomeStatementError ? error.message : 'não foi possível ler. Use o PDF original, sem senha e com texto selecionável.'}`);
      }
    }
    setItems(next);
    setErrors(problems);
    setBusy(false);
  }

  const comparisons = items.map(item => {
    const { statement } = item;
    const target = item.target < payers.length ? item.target : -1;
    const rows = compareStatement(statement, target < 0 ? NO_VALUES : totalsOf(payers[target]!));
    // O 13º do informe é líquido; o da ficha é bruto. Não é divergência.
    const differences = rows.filter(row => target >= 0 && row.difference !== 0 && row.field !== 'decimoCents');
    const different = differences.length;
    const equal = target >= 0 && different === 0;
    const shared = target >= 0 && items.filter(entry => entry.target === target).length > 1;
    return { statement, target, rows, differences, different, equal, shared };
  });
  const linked = new Set(comparisons.map(entry => entry.target).filter(index => index >= 0));
  const missing = payers.flatMap((payer, index) => linked.has(index) ? [] : [payerLabel(index, payer.name)]);
  const matched = comparisons.filter(entry => entry.equal && !entry.shared).length;

  return (
    <div className="space-y-3">
      <label className={`flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-quantum-accent focus-within:outline focus-within:outline-2 focus-within:outline-quantum-accent ${busy ? 'opacity-60' : 'cursor-pointer'}`}>
        <FileText className="h-4 w-4" aria-hidden="true" /> Conferir com os informes em PDF
        <input
          ref={fileInput} type="file" multiple accept="application/pdf,.pdf" className="sr-only" disabled={busy}
          onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void read(files); }}
        />
      </label>
      {busy && <p role="status" className="text-sm">Lendo os informes neste aparelho…</p>}
      {errors.length > 0 && <ul role="alert" className="space-y-1 text-sm text-[var(--q-badge-danger-fg)]">{errors.map(e => <li key={e} className="break-words">{e}</li>)}</ul>}
      {items.length > 0 && (
        <div className="space-y-1">
          <p role="status" aria-label="Conferência dos informes" className="text-sm font-medium">
            <span className="block break-words">
              Fontes da tela com informe associado: {linked.size} de {payers.length}.
              {missing.length > 0 && ` Sem informe associado: ${missing.join(', ')}.`}
            </span>
            Informes com valores coincidentes em fontes distintas: {matched} de {items.length} lidos.
          </p>
          <p className="text-xs text-quantum-fgMuted">Confira se cada informe corresponde à fonte escolhida. O 13º bruto não entra nessa comparação.</p>
          <p className="text-xs text-quantum-fgMuted">Leitura neste aparelho, sem envio e sem gravar. Nada muda na simulação até você usar os valores. Retirar o informe mantém os valores já aplicados.</p>
        </div>
      )}
      <div className="ir-statements grid min-w-0 gap-3">
        {comparisons.map(({ statement, target, rows, differences, different, equal, shared }, index) => {
          const setTarget = (value: number) => setItems(list => list.map((entry, i) => i === index ? { ...entry, target: value } : entry));
          return (
            <section key={statement.payerId} aria-label={`Informe da fonte ${statement.payerId}`} className="min-w-0 space-y-2 rounded-lg border border-quantum-border p-3 text-sm">
              <h3 className="break-words font-medium text-quantum-fg">Informe da fonte {statement.payerId}</h3>
              <label className="block text-quantum-fgMuted">
                Comparar com
                <select disabled={busy}
                  className="mt-1 block min-h-11 w-full rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2 text-quantum-fg"
                  value={target} onChange={e => setTarget(Number(e.target.value))}
                >
                  {payers.map((payer, i) => <option key={i} value={i}>{payerLabel(i, payer.name)}</option>)}
                  {canAdd && <option value={-1}>Fonte que ainda não está na tela</option>}
                </select>
              </label>
              <div className="overflow-x-auto">
                <table aria-label="Comparação dos valores do informe com a tela" className="w-full text-xs tabular-nums sm:text-sm">
                  <thead className="text-left text-xs text-quantum-fgMuted">
                    <tr><th scope="col" className="py-1 font-medium">Valor</th><th scope="col" className="py-1 text-right font-medium">Informe</th><th scope="col" className="py-1 text-right font-medium">Tela</th></tr>
                  </thead>
                  <tbody className="divide-y divide-quantum-border">
                    {rows.map(row => (
                      <tr key={row.field}>
                        <th scope="row" className="py-1.5 pr-2 text-left [overflow-wrap:anywhere] font-normal text-quantum-fg">{row.label}
                          {differences.includes(row) && <span className="block font-semibold">Valor diferente</span>}
                        </th>
                        <td className="py-1.5 text-right">{formatBRL(row.document)}</td>
                        <td className={`py-1.5 pl-2 text-right ${differences.includes(row) ? 'font-semibold text-[var(--q-badge-warning-fg)]' : ''}`}>{target < 0 ? '—' : formatBRL(row.screen)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p role="status" tabIndex={-1} className={equal && !shared ? 'text-quantum-accent' : 'text-quantum-fgMuted'}>
                {shared && 'Há mais de um informe ligado a esta fonte. Revise a seleção. '}
                {equal ? (shared ? 'Os valores coincidem, mas este informe não entra na contagem.' : 'Confere com a tela.') : target < 0 ? 'Fonte ainda fora da soma.' : `${different} ${different === 1 ? 'valor diferente' : 'valores diferentes'}. Para a declaração, vale o informe.`}
                {' '}No informe, o 13º já vem sem os descontos.
              </p>
              {(statement.privatePensionCents > 0 || statement.alimonyCents > 0) && (
                <p className="text-quantum-fgMuted">
                  Confira no passo 3: {[statement.privatePensionCents > 0 && `previdência complementar ${formatBRL(statement.privatePensionCents)}`,
                    statement.alimonyCents > 0 && `pensão alimentícia ${formatBRL(statement.alimonyCents)}`].filter(Boolean).join(' e ')}.
                </p>
              )}
              <div className="flex flex-wrap gap-x-4">
                {!equal && (target >= 0 || canAdd) && (
                  <button type="button" disabled={busy} className="min-h-11 font-medium text-quantum-accent" onClick={event => {
                    // O botão desaparece quando os valores conferem.
                    pendingFocus.current = event.currentTarget.closest('section')?.querySelector<HTMLElement>('[role="status"]') ?? null;
                    onUse(target, statement.values);
                    if (target < 0) setTarget(payers.length);
                  }}>{target < 0 ? 'Adicionar esta fonte' : 'Usar os valores do informe'}</button>
                )}
                <button type="button" disabled={busy} className="min-h-11 text-quantum-fgMuted" onClick={event => {
                  const card = event.currentTarget.closest('section');
                  const adjacent = card?.nextElementSibling ?? card?.previousElementSibling;
                  pendingFocus.current = adjacent?.querySelector('select') ?? fileInput.current;
                  setItems(list => list.filter(entry => entry.statement.payerId !== statement.payerId));
                }}>Retirar da conferência</button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

const NO_VALUES: PayerTotals = { taxableCents: 0, withholdingCents: 0, officialPensionCents: 0, decimoCents: 0, decimoWithholdingCents: 0 };

function totalsOf({ taxableCents, withholdingCents, officialPensionCents, decimoCents, decimoWithholdingCents }: PayerIncome): PayerTotals {
  return { taxableCents, withholdingCents, officialPensionCents, decimoCents, decimoWithholdingCents };
}
