import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { isCivilDay, previewPayrollCredit } from './previewPayrollCredit';
import type { RhnetPreview } from './readRhnetPayslip';
import type { readPayrollCredit } from './readPayrollCredit';

type Props = {
  uid: string;
  accounts: readonly Account[];
  preview: RhnetPreview;
  format: (value: Centavos) => string;
};

type Result = Awaited<ReturnType<typeof readPayrollCredit>>;

export default function PayrollCreditReview({ uid, accounts, preview, format }: Props) {
  const prefix = useId();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [accountId, setAccountId] = useState('');
  const [date, setDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const available = accounts.filter(a => a.type === 'corrente' || a.type === 'poupanca');
  const active = available.some(a => a.id === accountId);
  const check = active && result?.status === 'complete' ? previewPayrollCredit({
    payroll: preview, bank: { uid, accountId, date, complete: true, rows: result.rows }, selectedId,
  }) : null;
  const candidate = check?.status === 'review-required' || check?.status === 'confirmed-preview' ? check : null;
  const description = candidate && result?.status === 'complete'
    ? result.rows.find(row => row.id === candidate.transactionId)?.description : '';
  const today = todayLocalISO();
  const canSearch = active && isCivilDay(date) && date <= today && preview.net > 0;

  function clear() {
    request.current?.abort();
    setLoading(false);
    setResult(null);
    setSelectedId('');
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSearch) return;
    clear();
    const current = new AbortController();
    request.current = current;
    setLoading(true);
    try {
      const { readPayrollCredit: read } = await import('./readPayrollCredit');
      const next = await read({ uid, accountId, date }, current.signal);
      if (!current.signal.aborted) setResult(next);
    } catch {
      if (!current.signal.aborted) setResult({ status: 'unavailable' });
    } finally {
      if (!current.signal.aborted) setLoading(false);
    }
  }

  return <form onSubmit={event => { void search(event); }}>
    <fieldset className="space-y-2 rounded-lg border border-quantum-fgMuted/25 p-3 text-sm">
      <legend className="px-1 font-semibold">Conferir no extrato OFX</legend>
      <p>Informe a conta e o dia do crédito no banco, que pode ser diferente do mês da folha. A conferência não salva vínculos nem cria lançamentos.</p>
      {preview.net <= 0 ? <p>Esta folha não tem líquido positivo para conferir.</p> : <>
        <div className="flex flex-wrap gap-3">
          <label htmlFor={prefix + '-account'} className="flex flex-col gap-1">Conta do crédito
            <select id={prefix + '-account'} value={active ? accountId : ''} onChange={e => { clear(); setAccountId(e.target.value); }}
              className="rounded border border-quantum-fgMuted bg-quantum-bg p-2">
              <option value="">Selecione uma conta</option>
              {available.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label htmlFor={prefix + '-date'} className="flex flex-col gap-1">Data do crédito no extrato
            <input id={prefix + '-date'} type="date" value={date} max={today}
              onChange={e => { clear(); setDate(e.target.value); }}
              className="rounded border border-quantum-fgMuted bg-quantum-bg p-2" />
          </label>
        </div>
        <button type="submit" disabled={!canSearch || loading} className="rounded border border-quantum-fgMuted px-3 py-2 disabled:opacity-50">
          Buscar crédito existente
        </button>
      </>}
      {loading && <p role="status">Conferindo lançamentos da conta…</p>}
      {active && result?.status === 'unavailable' && <p role="alert">Não consegui conferir o extrato. Tente de novo.</p>}
      {check?.status === 'ambiguous' && <p role="alert">Há mais de um crédito com o mesmo valor nesse dia. Confira qual é o salário em Movimentações.</p>}
      {check?.status === 'not-found' && <p role="status">Não encontrei crédito OFX com o valor líquido nessa conta e data. Nenhum lançamento foi criado.</p>}
      {candidate && <>
        <p role="status">Crédito existente: {format(preview.net)}{description ? ' · ' + description : ''}.</p>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={candidate.status === 'confirmed-preview'}
            onChange={e => setSelectedId(e.target.checked ? candidate.transactionId : '')} />
          Reconheço este crédito como o pagamento desta folha.
        </label>
      </>}
      {check?.status === 'confirmed-preview' && <p role="status">Comparação confirmada nesta tela. O líquido já está em Movimentações; os descontos não geram outra saída.</p>}
    </fieldset>
  </form>;
}
