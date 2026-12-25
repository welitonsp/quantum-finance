// Importação de várias faturas de cartão: lê todas, pede o cartão uma vez e
// mostra uma revisão única. Cada fatura é gravada separada das outras.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import type { CreditCard, Transaction } from '../../../shared/types/transaction';
import type { CardInvoiceSummary } from '../../../shared/lib/itauCardInvoice';
import { formatBRL, type Centavos } from '../../../shared/types/money';
import { getTransactionAbsCentavos, isIncome } from '../../../utils/transactionUtils';
import type { ImportResult, ParsedTransaction } from './importTypes';
import { processResolvedImportBatch } from './processResolvedImportBatch';
import {
  netChargesCents, planBatch, reviewInvoice, rowsToSave,
  type BatchFile, type BatchInvoice, type HeldFile, type HoldReason, type InvoiceReview,
} from './batchInvoices';

type Stage = 'reading' | 'checking' | 'review' | 'saving' | 'done';
type ParsedInvoice = ParsedTransaction[] & { cardInvoice?: CardInvoiceSummary | null };
interface Reviewed { invoice: BatchInvoice; review: InvoiceReview }
interface SaveOutcome { key: string; dueDateISO: string; ok: boolean; added: number; duplicates: number; invalid: number }

interface Props {
  files: readonly File[];
  uid: string | undefined;
  cards: readonly CreditCard[];
  parseFile: (file: File, opts?: Record<string, unknown>) => Promise<ParsedInvoice>;
  /** Tudo o que já existe no cartão perto dessas linhas; null quando não deu para conferir. */
  loadHistory: (cardId: string, rows: readonly ParsedTransaction[]) => Promise<Transaction[] | null>;
  /** Preenche a categoria nas próprias linhas. */
  categorize: (rows: readonly ParsedTransaction[]) => Promise<void>;
  onSave: (rows: ParsedTransaction[]) => Promise<ImportResult | void>;
  /** Lendo, conferindo ou gravando: a janela não pode fechar. */
  onBusyChange: (busy: boolean) => void;
  onOpenSingle: (file: File) => void;
  onRestart: () => void;
  onClose: () => void;
}

const brl = (cents: number) => formatBRL(cents as Centavos);
const br = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function holdText(reason: HoldReason, summary: CardInvoiceSummary | null): string {
  switch (reason) {
    case 'locked': return 'O PDF tem senha.';
    case 'unreadable': return 'Não consegui ler este arquivo. O limite é de 10 MB.';
    case 'not_invoice': return 'Não reconheci como fatura com total para conferir. Importe este arquivo sozinho.';
    case 'no_due_date': return 'Não achei o vencimento da fatura. Importe este arquivo sozinho.';
    case 'total_mismatch': return summary && summary.checkedAgainstCents !== null
      ? `As linhas somam ${brl(summary.sumCents)}, mas a fatura diz ${brl(summary.checkedAgainstCents)}.`
      : 'Não achei o total na fatura para conferir.';
    case 'repeated': return 'É a mesma fatura de outro arquivo escolhido.';
    case 'same_due_date': return 'Há duas faturas diferentes com vencimento no mesmo mês. Importe cada uma sozinha, no cartão certo.';
    case 'history': return 'Não consegui conferir o que já está no cartão. Tente de novo.';
  }
}

const OPEN_SINGLE: ReadonlySet<HoldReason> = new Set(['not_invoice', 'no_due_date', 'total_mismatch', 'same_due_date']);

export function BatchInvoicePanel({
  files, uid, cards, parseFile, loadHistory, categorize, onSave, onBusyChange, onOpenSingle, onRestart, onClose,
}: Props) {
  const [stage, setStage] = useState<Stage>('reading');
  const [progress, setProgress] = useState(0);
  const [read, setRead] = useState<BatchFile[]>([]);
  const [cardId, setCardId] = useState('');
  const [reviewed, setReviewed] = useState<Reviewed[]>([]);
  const [held, setHeld] = useState<HeldFile[]>([]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [restoreDeleted, setRestoreDeleted] = useState(false);
  const [includeManualMatches, setIncludeManualMatches] = useState(false);
  const [outcomes, setOutcomes] = useState<SaveOutcome[]>([]);
  const [password, setPassword] = useState('');
  const [passwordTried, setPasswordTried] = useState(false);
  // Cada leitura ou conferência nova invalida a anterior que ainda não terminou.
  const run = useRef(0);

  const busy = stage === 'reading' || stage === 'checking' || stage === 'saving';
  useEffect(() => { onBusyChange(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { run.current++; onBusyChange(false); }, [onBusyChange]);

  const readOne = useCallback(async (file: File, key: string, pwd: string): Promise<BatchFile> => {
    try {
      const rows = await parseFile(file, pwd ? { password: pwd } : {});
      return { key, file, rows, summary: rows.cardInvoice ?? null, problem: null };
    } catch (error) {
      const locked = error instanceof Error && error.message === 'PASSWORD_REQUIRED';
      return { key, file, rows: [], summary: null, problem: locked ? 'locked' : 'unreadable' };
    }
  }, [parseFile]);

  const check = useCallback(async (items: readonly BatchFile[], targetId: string) => {
    const mine = ++run.current;
    const card = cards.find(item => item.id === targetId);
    setCardId(targetId);
    setReviewed([]);
    setSkipped(new Set());
    setRestoreDeleted(false);
    setIncludeManualMatches(false);
    if (!card) { setHeld([]); setStage('review'); return; }
    setStage('checking');
    const plan = planBatch(items, card);
    const heldNow = [...plan.held];
    const results = await Promise.all(plan.ready.map(async (invoice): Promise<Reviewed | null> => {
      try {
        const history = await loadHistory(card.id, invoice.rows);
        return history ? { invoice, review: reviewInvoice(invoice, card.id, history) } : null;
      } catch { return null; }
    }));
    if (mine !== run.current) return;
    const ok: Reviewed[] = [];
    results.forEach((result, index) => {
      const invoice = plan.ready[index]!;
      if (result) ok.push(result);
      else heldNow.push({ key: invoice.key, file: invoice.file, summary: invoice.summary, reason: 'history' });
    });
    await categorize([...new Set(ok.flatMap(({ review }) => [...review.fresh, ...review.freshWithDeleted]))]);
    if (mine !== run.current) return;
    setReviewed(ok);
    setHeld(heldNow);
    setStage('review');
  }, [cards, loadHistory, categorize]);

  // Lê uma vez os arquivos escolhidos. As funções mudam a cada atualização da
  // lista de lançamentos, e isso não pode recomeçar a leitura.
  const latest = useRef({ readOne, check, cards });
  latest.current = { readOne, check, cards };
  useEffect(() => {
    const mine = ++run.current;
    void (async () => {
      const items: BatchFile[] = [];
      for (const [index, file] of files.entries()) {
        setProgress(index + 1);
        items.push(await latest.current.readOne(file, String(index), ''));
        if (mine !== run.current) return;
      }
      setRead(items);
      const known = latest.current.cards;
      await latest.current.check(items, known.length === 1 ? known[0]!.id : '');
    })();
  }, [files]);

  const locked = read.filter(item => item.problem === 'locked');
  const unlock = async () => {
    const mine = ++run.current;
    setStage('reading');
    const items: BatchFile[] = [];
    let done = 0;
    for (const item of read) {
      if (item.problem === 'locked') {
        setProgress(++done);
        items.push(await readOne(item.file, item.key, password));
      } else items.push(item);
      if (mine !== run.current) return;
    }
    setPassword('');
    setPasswordTried(true);
    setRead(items);
    await check(items, cardId);
  };

  const choices = useMemo(() => ({ restoreDeleted, includeManualMatches }), [restoreDeleted, includeManualMatches]);
  const lines = useMemo(
    () => reviewed.map(item => ({ ...item, rows: rowsToSave(item.review, choices) })),
    [reviewed, choices],
  );
  const selected = lines.filter(line => line.rows.length > 0 && !skipped.has(line.invoice.key));
  const selectedRows = selected.reduce((sum, line) => sum + line.rows.length, 0);
  const deletedCount = reviewed.reduce((sum, { review }) => sum + review.deletedBefore.length, 0);
  const manualCount = reviewed.reduce((sum, { review }) => sum + review.manualMatches.size, 0);

  const toggle = (key: string) => setSkipped(prev => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const save = async () => {
    setStage('saving');
    const results: SaveOutcome[] = [];
    for (const [index, { invoice, rows }] of selected.entries()) {
      setProgress(index + 1);
      const base = { key: invoice.key, dueDateISO: invoice.dueDateISO };
      try {
        const { added, duplicates, invalidCount } = await processResolvedImportBatch(uid, rows, onSave);
        results.push({ ...base, ok: true, added, duplicates: duplicates ?? 0, invalid: invalidCount });
      } catch {
        // O detalhe já foi registrado por quem grava; as outras faturas seguem.
        results.push({ ...base, ok: false, added: 0, duplicates: 0, invalid: 0 });
      }
    }
    setOutcomes(results);
    setStage('done');
  };

  if (busy) {
    const text = stage === 'reading' ? `Lendo ${progress} de ${locked.length && read.length ? locked.length : files.length}`
      : stage === 'checking' ? 'Conferindo totais e linhas repetidas'
        : `Gravando fatura ${progress} de ${selected.length}`;
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-10 text-center">
        <Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-quantum-accent" />
        <p className="text-sm font-semibold text-quantum-fg">{text}</p>
      </div>
    );
  }

  const heldList = held.length > 0 && (
    <section aria-label="Arquivos que ficam de fora" className="space-y-2 rounded-2xl border border-gold/30 bg-gold/10 p-3">
      <p className="text-sm font-semibold text-quantum-fg">
        {count(held.length, 'arquivo fica de fora', 'arquivos ficam de fora')}
      </p>
      <ul className="space-y-2 text-xs text-quantum-fg">
        {held.map(item => (
          <li key={item.key} className="space-y-1">
            <p className="break-all font-semibold">{item.file.name}</p>
            <p>{holdText(item.reason, item.summary)}</p>
            {stage === 'done' && OPEN_SINGLE.has(item.reason) && (
              <button type="button" className="min-h-11 font-semibold text-quantum-accent" onClick={() => onOpenSingle(item.file)}>
                Conferir este arquivo <span className="sr-only">{item.file.name}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );

  if (stage === 'done') {
    const added = outcomes.reduce((sum, item) => sum + item.added, 0);
    const failed = outcomes.filter(item => !item.ok).length;
    const Icon = failed ? AlertTriangle : CheckCircle2;
    return (
      <div className="space-y-4">
        <div role="status" className="flex items-start gap-3">
          <Icon aria-hidden="true" className={`mt-0.5 h-6 w-6 shrink-0 ${failed ? 'text-gold' : 'text-quantum-accent'}`} />
          <div>
            <p className="text-base font-semibold text-quantum-fg">
              {count(added, 'lançamento gravado', 'lançamentos gravados')} em {count(outcomes.length - failed, 'fatura', 'faturas')}
            </p>
            {failed > 0 && (
              <p className="text-sm text-quantum-fgMuted">
                {count(failed, 'fatura não teve', 'faturas não tiveram')} a gravação confirmada. Escolha o arquivo de novo: o que já entrou não é duplicado.
              </p>
            )}
          </div>
        </div>
        <ul className="divide-y divide-quantum-border rounded-2xl border border-quantum-border px-3 text-sm text-quantum-fg">
          {outcomes.map(item => (
            <li key={item.key} className="flex flex-wrap justify-between gap-x-4 py-2.5">
              <span>Vence {br(item.dueDateISO)}</span>
              <span className={item.ok ? 'text-quantum-fgMuted' : 'text-quantum-red'}>
                {item.ok
                  ? [
                    count(item.added, 'novo', 'novos'),
                    item.duplicates > 0 && `${item.duplicates} já no app`,
                    item.invalid > 0 && count(item.invalid, 'linha inválida de fora', 'linhas inválidas de fora'),
                  ].filter(Boolean).join(', ')
                  : 'Gravação não confirmada'}
              </span>
            </li>
          ))}
        </ul>
        {heldList}
        <button type="button" className="btn-quantum-primary w-full" onClick={onClose}>Fechar</button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="batch-card" className="block text-xs font-semibold text-quantum-fgMuted">
          Cartão das faturas
        </label>
        <select
          id="batch-card"
          value={cardId}
          onChange={event => void check(read, event.target.value)}
          className="w-full rounded-xl border border-quantum-border bg-quantum-bg px-3 py-2.5 text-sm text-quantum-fg"
        >
          <option value="">Escolha o cartão</option>
          {cards.map(card => <option key={card.id} value={card.id}>{card.name}</option>)}
        </select>
        {cards.length === 0 && (
          <p role="alert" className="text-xs text-quantum-fg">Cadastre o cartão em Cartões antes de importar as faturas.</p>
        )}
      </div>

      {locked.length > 0 && (
        <form
          className="space-y-2 rounded-2xl border border-quantum-border p-3"
          onSubmit={event => { event.preventDefault(); if (password) void unlock(); }}
        >
          <label htmlFor="batch-password" className="block text-xs font-semibold text-quantum-fgMuted">
            {count(locked.length, 'PDF tem senha', 'PDFs têm senha')}. Senha dos arquivos
          </label>
          <div className="flex gap-2">
            <input
              id="batch-password" type="password" autoComplete="new-password" data-form-type="other"
              value={password} onChange={event => setPassword(event.target.value)}
              aria-invalid={passwordTried || undefined}
              aria-describedby={passwordTried ? 'batch-password-error' : undefined}
              className="input-quantum min-w-0 flex-1"
            />
            <button type="submit" disabled={!password} className="btn-quantum-secondary disabled:opacity-40">Abrir</button>
          </div>
          {passwordTried && (
            <p id="batch-password-error" role="alert" className="text-xs text-quantum-red">Essa senha não abriu todos os arquivos.</p>
          )}
        </form>
      )}

      {lines.length > 0 && (
        <ul aria-label="Faturas para importar" className="divide-y divide-quantum-border rounded-2xl border border-quantum-border px-3">
          {lines.map(({ invoice, review, rows }) => {
            const nothingNew = rows.length === 0;
            const left = review.freshWithDeleted.length - rows.length;
            const due = br(invoice.dueDateISO);
            return (
              <li key={invoice.key} className="py-3">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox" className="mt-1 h-4 w-4 shrink-0"
                    checked={!nothingNew && !skipped.has(invoice.key)} disabled={nothingNew}
                    onChange={() => toggle(invoice.key)}
                    aria-label={`Importar a fatura que vence em ${due}`}
                  />
                  <span className="min-w-0 flex-1 space-y-0.5">
                    <span className="flex flex-wrap justify-between gap-x-3 text-sm font-semibold text-quantum-fg">
                      <span>Vence {due}</span>
                      <span className="font-mono">{brl(invoice.summary.sumCents)}</span>
                    </span>
                    <span className="block text-xs text-quantum-fgMuted">
                      {count(invoice.rows.length, 'lançamento', 'lançamentos')}, soma igual ao total da fatura
                    </span>
                    <span className="block text-xs text-quantum-fg">
                      {nothingNew && left === 0 && review.missingRepeats === 0 ? 'Já está toda no app' : [
                        `${count(rows.length, 'novo', 'novos')}`,
                        review.alreadySaved > 0 && `${review.alreadySaved} já no app`,
                        left > 0 && `${left} de fora`,
                      ].filter(Boolean).join(', ')}
                    </span>
                    {review.missingRepeats > 0 && (
                      <span className="block text-xs text-gold">
                        {count(review.missingRepeats, 'linha igual aparece', 'linhas iguais aparecem')} mais vezes na fatura do que no app. Confira em Movimentações.
                      </span>
                    )}
                  </span>
                </label>
                {rows.length > 0 && (
                  <details className="mt-1 pl-7 text-xs">
                    <summary className="cursor-pointer py-2 text-quantum-accent">Ver lançamentos <span className="sr-only">da fatura que vence em {due}</span></summary>
                    <ul className="max-h-60 space-y-1.5 overflow-y-auto text-quantum-fg">
                      {rows.map(tx => (
                        <li key={tx.id} className="flex justify-between gap-3">
                          <span className="min-w-0 break-words">
                            {br(String(tx.date))} {tx.description}
                            <span className="text-quantum-fgMuted"> ({tx.category})</span>
                          </span>
                          <span className="shrink-0 font-mono">
                            {isIncome(tx.type) ? '+' : '-'}{brl(getTransactionAbsCentavos(tx))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {deletedCount > 0 && (
        <label className="flex items-start gap-3 text-xs text-quantum-fg">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={restoreDeleted} onChange={event => setRestoreDeleted(event.target.checked)} />
          <span>Importar de novo {count(deletedCount, 'lançamento que você já excluiu', 'lançamentos que você já excluiu')}. Sem marcar, ficam de fora.</span>
        </label>
      )}
      {manualCount > 0 && (
        <label className="flex items-start gap-3 text-xs text-quantum-fg">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={includeManualMatches} onChange={event => setIncludeManualMatches(event.target.checked)} />
          <span>
            Importar também {count(manualCount, 'linha parecida', 'linhas parecidas')} com o que você já lançou à mão neste cartão. Sem marcar, ficam de fora para não contar duas vezes.
          </span>
        </label>
      )}

      {heldList}

      {selected.length > 0 && (
        <p className="text-xs text-quantum-fgMuted">
          Lançamentos selecionados: <strong className="font-mono text-quantum-fg">{brl(netChargesCents(selected.flatMap(line => line.rows)))}</strong> em {count(selected.length, 'fatura', 'faturas')}. O pagamento da fatura não entra, porque já está no extrato da conta. A categoria pode ser trocada depois em Movimentações.
        </p>
      )}
      {/* Com muitas faturas a lista rola; o botão de importar fica sempre à vista. */}
      <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap gap-3 rounded-b-3xl border-t border-quantum-border bg-quantum-card px-6 py-4">
        <button type="button" className="btn-quantum-secondary" onClick={onRestart}>Escolher outros</button>
        <button type="button" className="btn-quantum-primary flex-1 disabled:opacity-40" disabled={selectedRows === 0} onClick={() => void save()}>
          {selectedRows === 0 ? 'Nada novo para importar' : `Importar ${count(selectedRows, 'lançamento', 'lançamentos')}`}
        </button>
      </div>
    </div>
  );
}
