import { monthLabel } from './payrollDisplay';
import { useEffect, useId, useMemo, useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import type { AnnualTaxSummary } from './annualTaxSummary';
import { useDebts } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import { extractPayrollLoans, isNewLoan, isRecentPayslip, planLoanSync } from './payrollLoans';
import PayrollLoansSync from './PayrollLoansSync';
import PayrollSavePanel from './PayrollSavePanel';
import PayslipOverview from './PayslipOverview';
import type { RhnetPreview } from './readRhnetPayslip';

/** Um ano de contracheques, com 13º e complementar. Acima disso a leitura fica longa demais no celular. */
export const MAX_BATCH_FILES = 15;

type Item =
  | { status: 'waiting' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; preview: RhnetPreview };


function BatchItem({ uid, name, item, repeated, loans, canSave, format, onSaved, onOpenInIR }: {
  uid: string; name: string; item: Extract<Item, { status: 'ready' }>; repeated: boolean; loans: { fresh: number; toSettle: number }; canSave: boolean;
  format: (value: Centavos) => string; onSaved: () => void;
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
}) {
  const panel = useId();
  const [open, setOpen] = useState(false);
  // Depois de aberta, a conferência fica montada: fechar não perde a confirmação em andamento.
  const [visited, setVisited] = useState(false);
  const [saved, setSaved] = useState(false);
  const { preview } = item;
  const month = monthLabel(preview.reference);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-semibold">{month} · líquido {format(preview.net)}{saved && ' · salva'}</p>
        <p className="break-words text-quantum-fgMuted">{name} · bruto {format(preview.gross)} · descontos {format(preview.discounts)}</p>
      </div>
      <button type="button" aria-expanded={open} aria-controls={panel} aria-label={`${open ? 'Fechar' : 'Conferir'} ${month}, ${name}`}
        className={`${moduleSecondaryButton} min-h-11`} onClick={() => { setVisited(true); setOpen(value => !value); }}>
        {open ? 'Fechar' : canSave && !saved ? 'Conferir e salvar' : 'Conferir'}
      </button>
    </div>
    {repeated && <p role="note" className="text-quantum-fgMuted">Há outro arquivo desta lista com a mesma competência. Confira qual é a folha mensal antes de salvar.</p>}
    {loans.fresh > 0 && <p role="note">{loans.fresh === 1 ? 'Empréstimo novo encontrado' : `${loans.fresh} empréstimos novos encontrados`} neste contracheque. Abra a conferência para cadastrar em Dívidas.</p>}
    {loans.toSettle > 0 && <p role="note">Este contracheque pagou {loans.toSettle === 1 ? 'parcela de 1 empréstimo' : `parcelas de ${loans.toSettle} empréstimos`}. Abra a conferência para dar baixa em Dívidas.</p>}
    <div id={panel} hidden={!open} className="space-y-4">
      {visited && <>
        <PayslipOverview preview={preview} format={format} />
        {canSave && <PayrollSavePanel uid={uid} preview={preview} onOpenInIR={onOpenInIR} onSaved={() => { setSaved(true); onSaved(); }} />}
        {canSave && <PayrollLoansSync uid={uid} preview={preview} format={format} />}
      </>}
    </div>
  </>;
}

/** Lê vários contracheques em sequência. Um PDF com problema não interrompe os outros e nada é salvo sozinho. */
export default function PayrollBatchImport({ uid, files, canSave, format, onSaved, onOpenInIR }: {
  uid: string; files: readonly File[]; canSave: boolean; format: (value: Centavos) => string; onSaved: () => void;
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
}) {
  const title = useId();
  const { debts, loading: debtsLoading } = useDebts(canSave ? uid : '');
  const loansIn = (preview: RhnetPreview) => {
    const plan = !canSave || debtsLoading ? [] : planLoanSync(preview.reference, extractPayrollLoans(preview.items), debts);
    return {
      fresh: isRecentPayslip(preview.reference, todayLocalISO()) ? plan.filter(isNewLoan).length : 0,
      toSettle: plan.filter(p => p.kind === 'update').length,
    };
  };
  const accepted = useMemo(() => files.slice(0, MAX_BATCH_FILES), [files]);
  const [items, setItems] = useState<Item[]>(() => accepted.map(() => ({ status: 'waiting' })));
  useEffect(() => {
    let active = true;
    const finish = (position: number, item: Item) => {
      if (active) setItems(previous => previous.map((current, i) => (i === position ? item : current)));
    };
    void (async () => {
      for (const [position, file] of accepted.entries()) {
        if (!active) return;
        try {
          const { readRhnetDocument, RhnetReadError } = await import('./readRhnetPayslip');
          try {
            const document = await readRhnetDocument(file);
            finish(position, document.kind === 'monthly'
              ? { status: 'ready', preview: document.preview }
              : { status: 'failed', message: 'É uma ficha financeira anual. Abra este arquivo na aba Ficha anual.' });
          } catch (error) {
            finish(position, { status: 'failed', message: error instanceof RhnetReadError ? error.message : 'Não foi possível ler o PDF.' });
          }
        } catch {
          finish(position, { status: 'failed', message: 'Não foi possível abrir o leitor. Tente novamente.' });
        }
      }
    })();
    return () => { active = false; };
  }, [accepted]);

  const done = items.filter(item => item.status !== 'waiting').length;
  const ready = items.filter(item => item.status === 'ready').length;
  const reading = done < items.length;
  const count = new Map<string, number>();
  for (const item of items) if (item.status === 'ready') count.set(item.preview.reference, (count.get(item.preview.reference) ?? 0) + 1);
  // Do mês mais antigo para o mais novo, para as parcelas de consignado avançarem na ordem certa.
  const order = items.map((item, position) => ({ item, position, key: item.status === 'ready' ? item.preview.reference : '9999' }))
    .sort((a, b) => (reading ? 0 : a.key.localeCompare(b.key)) || a.position - b.position);
  return <section aria-labelledby={title} className={`${moduleCard} space-y-3 p-4 text-sm sm:p-5`}>
    <h3 id={title} className="font-semibold">Contracheques escolhidos</h3>
    <p role="status">{reading ? `Lendo ${done + 1} de ${items.length}…` : `${ready} de ${items.length} ${items.length === 1 ? 'arquivo lido' : 'arquivos lidos'}.`}</p>
    {canSave && !reading && ready > 0 && <p className="text-quantum-fgMuted">Nada foi salvo ainda. Confira e salve um mês de cada vez.</p>}
    {files.length > accepted.length && <p role="alert">Li os primeiros {MAX_BATCH_FILES} arquivos. Importe os outros {files.length - accepted.length} depois.</p>}
    <ul aria-label="Arquivos da fila" className="divide-y divide-quantum-border">
      {order.map(({ item, position }) => {
        const name = accepted[position]!.name;
        return <li key={position} className="space-y-2 py-3">
          {item.status === 'ready' ? <BatchItem uid={uid} name={name} item={item} canSave={canSave} format={format}
            loans={loansIn(item.preview)} repeated={(count.get(item.preview.reference) ?? 0) > 1} onSaved={onSaved} onOpenInIR={onOpenInIR} />
            : <>
              <p className="break-words font-medium">{name}</p>
              {item.status === 'waiting' ? <p className="text-quantum-fgMuted">Na fila</p> : <p role="alert">{item.message}</p>}
            </>}
        </li>;
      })}
    </ul>
  </section>;
}
