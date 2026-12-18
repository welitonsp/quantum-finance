import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { planAnnualPayrollMonths, type SkippedAnnualMonth } from './annualPayrollMonths';
import PayrollSourceField from './PayrollSourceField';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import { savePayrollPreview } from './savePayrollPreview';

const skippedText: Record<SkippedAnnualMonth['reason'], string> = {
  not_released: 'pagamento ainda não liberado',
  reversal: 'tem estorno; salve pelo contracheque do mês',
  mismatch: 'os totais do mês não fecham',
};

type MonthStatus = Awaited<ReturnType<typeof savePayrollPreview>>['status'] | 'pending';

const statusText: Record<MonthStatus, string> = {
  pending: 'Aguardando',
  saved: 'Salva',
  already_saved: 'Já estava salva',
  review_revision: 'Já existe outra versão; mantida',
  session: 'Sessão expirada',
  unavailable: 'Não salva',
};

export default function AnnualPayrollSavePanel({ uid, payroll, onSaved }: {
  uid: string; payroll: AnnualPayroll; onSaved?: () => void;
}) {
  const id = useId();
  const sending = useRef(false);
  const plan = useMemo(() => planAnnualPayrollMonths(payroll), [payroll]);
  const months = plan.months;
  const [label, setLabel] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statuses, setStatuses] = useState<Record<string, MonthStatus>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current || !confirmed || !label.trim() || !months.length) return;
    sending.current = true;
    setSaving(true);
    let savedAny = false;
    try {
      for (const month of months) {
        const done = statuses[month.reference];
        if (done === 'saved' || done === 'already_saved' || done === 'review_revision') continue;
        // Um mês por vez: o servidor serializa as gravações do titular.
        const { status } = await savePayrollPreview(uid, label, month, null);
        setStatuses(prev => ({ ...prev, [month.reference]: status }));
        if (status === 'saved' || status === 'already_saved') savedAny = true;
        if (status === 'session') break;
      }
    } finally {
      sending.current = false;
      setSaving(false);
      if (savedAny) onSaved?.();
    }
  }

  const values = months.map(m => statuses[m.reference]);
  const finished = months.length > 0 && values.every(s => s === 'saved' || s === 'already_saved' || s === 'review_revision');
  const started = values.some(Boolean);
  const failed = values.some(s => s === 'unavailable' || s === 'session');
  return <form onSubmit={event => { void submit(event); }} className="space-y-3 rounded-[20px] border border-quantum-border bg-quantum-card p-4 text-sm">
    <h3 className="font-semibold">Salvar os meses da ficha no histórico</h3>
    <p>
      {months.length
        ? `Cada uma das ${months.length} competências de ${payroll.year} que podem ser salvas vira uma folha mensal no histórico, com as rubricas da ficha. O PDF não é enviado e nenhum lançamento é criado.`
        : 'Esta ficha não tem competências com valores para salvar.'}
    </p>
    {plan.skipped.length > 0 && <div role="note" aria-label="Meses que não serão salvos">
      <p className="font-medium">Estes meses não serão salvos:</p>
      <ul className="list-disc pl-5">{plan.skipped.map(m => <li key={m.reference}>
        {annualMonths[Number(m.reference.slice(5)) - 1]}/{payroll.year}: {skippedText[m.reason]}
      </li>)}</ul>
    </div>}
    {months.length > 0 && !finished && <>
      <PayrollSourceField uid={uid} id={id} value={label} disabled={saving || started} onChange={setLabel} />
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={confirmed} disabled={saving} onChange={event => setConfirmed(event.target.checked)} />
        Confirmei que a ficha é minha, da fonte e do ano exibidos.
      </label>
      <button type="submit" disabled={saving || !label.trim() || !confirmed}
        className="btn-quantum-primary min-h-11 rounded-xl px-4 py-2 font-semibold disabled:opacity-50">
        {saving ? 'Salvando meses…' : failed ? 'Tentar de novo os meses pendentes' : `Salvar ${months.length} meses`}
      </button>
    </>}
    {started && <ul aria-label={`Salvamento da ficha de ${payroll.year}`} className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
      {months.map(m => <li key={m.reference} className="flex justify-between gap-2">
        <span>{annualMonths[Number(m.reference.slice(5)) - 1]}/{payroll.year}</span>
        <span>{statusText[statuses[m.reference] ?? 'pending']}</span>
      </li>)}
    </ul>}
    {finished && <p role="status">
      Ficha de {payroll.year} concluída no histórico. Nenhum lançamento foi criado.
      {values.includes('review_revision') && ' Os meses que já tinham outra versão salva foram mantidos como estavam.'}
    </p>}
    {values.includes('session') && <p role="alert">Entre novamente e confirme a autenticação em duas etapas para continuar. Os meses já salvos não serão duplicados.</p>}
    {values.includes('unavailable') && <p role="alert">Alguns meses não foram salvos. Tente de novo; um mês já salvo não será duplicado.</p>}
  </form>;
}
