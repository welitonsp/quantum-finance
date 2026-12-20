import { SavedAnnualLink } from './SavedPayrollView';
import type { AnnualTaxSummary } from './annualTaxSummary';
import { useCallback, useId, useRef, useState, type FormEvent } from 'react';
import PayrollSourceField from './PayrollSourceField';
import type { RhnetPreview } from './readRhnetPayslip';
import { savePayrollPreview } from './savePayrollPreview';
import { moduleCard, modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';

export default function PayrollSavePanel({ uid, preview, onSaved, onOpenInIR }: { uid: string; preview: RhnetPreview; onSaved?: () => void; onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined }) {
  const id = useId();
  const sending = useRef(false);
  const [label, setLabel] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof savePayrollPreview>> | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !confirmed || !label.trim() || result?.status === 'review_revision') return;
    sending.current = true;
    setSaving(true);
    try {
      const next = await savePayrollPreview(uid, label, preview, null);
      setResult(next);
      if (next.status === 'saved' || next.status === 'already_saved') onSaved?.();
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }

  const saved = result?.status === 'saved' || result?.status === 'already_saved';
  const review = result?.status === 'review_revision';
  const changeLabel = useCallback((next: string) => { setLabel(next); setResult(null); setConfirmed(false); }, []);
  return <><form onSubmit={event => { void submit(event); }} className={`space-y-3 ${moduleCard} p-4 text-sm`}>
    <h3 className="font-semibold">Salvar folha no histórico</h3>
    <p>O Quantum guarda os valores e as rubricas conferidas. O PDF não é enviado e nenhum lançamento é criado.</p>
    {!saved && <>
      <PayrollSourceField uid={uid} id={id} value={label} disabled={saving} onChange={changeLabel} />
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={confirmed} disabled={saving} onChange={event => setConfirmed(event.target.checked)} />
        Confirmei que a folha mensal é minha, da fonte e competência exibidas.
      </label>
      {review && <p role="alert">Já existe uma folha diferente para essa fonte e competência. Mantive a versão salva. A conferência de retificações ainda não está disponível nesta tela.</p>}
      <button type="submit" disabled={saving || !label.trim() || !confirmed || review}
        className={`${modulePrimaryButton} min-h-11`}>
        {saving ? 'Salvando folha…' : 'Salvar folha'}
      </button>
    </>}
    {result?.status === 'saved' && <p role="status">Folha salva no histórico. Nenhum lançamento foi criado.</p>}
    {result?.status === 'already_saved' && <p role="status">Esta folha já está no histórico. Não foi criada outra cópia.</p>}
    {result?.status === 'session' && <p role="alert">Entre novamente e confirme a autenticação em duas etapas para salvar.</p>}
    {result?.status === 'unavailable' && <p role="alert">Não consegui confirmar o salvamento. Tente novamente; uma folha já salva não será duplicada.</p>}
  </form>
    {saved && result.recordId && <SavedAnnualLink uid={uid} recordId={result.recordId} reference={preview.reference} onOpenInIR={onOpenInIR} />}
  </>;
}
