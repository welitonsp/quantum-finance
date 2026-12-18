import { useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import type { Account, Transaction } from '../../shared/types/transaction';
import { transactionRepo } from '../../shared/services/transactionRepo';
import { listTransactionsInPeriodForDedupe } from '../../shared/services/supabase/transactionRepoSupabase';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import {
  decideNetLaunch, matchWindow, payrollNetDescription, payrollNetIdempotencyKey, PAYROLL_NET_TAG,
  type PayrollNetRecord,
} from './payrollNetLaunch';

/**
 * Preferências da fonte no aparelho: conta e dia do pagamento (D4). Sem valores nem dados pessoais.
 * A chave leva o usuário e um resumo do nome da fonte, nunca o nome em claro (auditoria 17/12).
 */
const LEGACY_PREFIX = 'quantum_payroll_pay:';
export function payrollPrefKey(uid: string, label: string): string {
  let hash = 0x811c9dc5; // FNV-1a 32 bits: só separa fontes, não protege segredo.
  for (const ch of label.trim().toLowerCase()) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `quantum_payroll_pay:${uid}:${hash.toString(16).padStart(8, '0')}`;
}
function parsePref(text: string | null): { accountId?: string; day?: number } {
  try {
    const raw: unknown = JSON.parse(text ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const { accountId, day } = raw as { accountId?: unknown; day?: unknown };
    return {
      ...(typeof accountId === 'string' ? { accountId } : {}),
      ...(Number.isInteger(day) && (day as number) >= 1 && (day as number) <= 31 ? { day: day as number } : {}),
    };
  } catch { return {}; }
}
export function readPayrollPref(uid: string, label: string): { accountId?: string; day?: number } {
  try {
    const key = payrollPrefKey(uid, label);
    const current = localStorage.getItem(key);
    if (current !== null) return parsePref(current);
    // Chave antiga (nome da fonte em claro): move para a nova e apaga.
    const legacyKey = `${LEGACY_PREFIX}${label.toLowerCase()}`;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy === null) return {};
    localStorage.removeItem(legacyKey);
    const pref = parsePref(legacy);
    if (pref.accountId && pref.day) localStorage.setItem(key, JSON.stringify(pref));
    return pref;
  } catch { return {}; }
}
function savePref(uid: string, label: string, accountId: string, day: number) {
  try { localStorage.setItem(payrollPrefKey(uid, label), JSON.stringify({ accountId, day })); } catch { /* preferência é opcional */ }
}
/** Pagamento no mês seguinte à competência, no dia lembrado (limitado ao fim do mês). */
function suggestedDate(competence: string, day: number | undefined): string {
  if (!day) return '';
  const y = Number(competence.slice(0, 4)); const m = Number(competence.slice(5, 7));
  const ny = m === 12 ? y + 1 : y; const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

type Step =
  | { kind: 'form' }
  | { kind: 'checking' }
  | { kind: 'existing'; candidates: Transaction[] }
  | { kind: 'previous'; previous: Transaction[] }
  | { kind: 'saving' }
  | { kind: 'done'; message: string }
  | { kind: 'error'; message: string };

export default function PayrollNetLaunch({ uid, record, accounts, format }: {
  uid: string; record: PayrollNetRecord; accounts: readonly Account[]; format: (value: Centavos) => string;
}) {
  const pref = readPayrollPref(uid, record.label);
  const usable = accounts.filter(a => a.type === 'corrente' || a.type === 'poupanca');
  const [accountId, setAccountId] = useState(pref.accountId && usable.some(a => a.id === pref.accountId) ? pref.accountId : usable[0]?.id ?? '');
  const [date, setDate] = useState(() => suggestedDate(record.competence, pref.day));
  const [launch, setLaunch] = useState(true);
  const [step, setStep] = useState<Step>({ kind: 'form' });

  async function create() {
    setStep({ kind: 'saving' });
    try {
      await transactionRepo.createManualTransactionWithHistory(uid, {
        description: payrollNetDescription(record), value_cents: record.net, type: 'entrada', category: 'Salário',
        date, accountId, tags: [PAYROLL_NET_TAG], isRecurring: false,
      }, payrollNetIdempotencyKey(record.id));
      setStep({ kind: 'done', message: `Líquido de ${format(record.net)} lançado em Movimentações.` });
    } catch (error) {
      logSanitizedFirebaseError('transaction_add', error);
      setStep({ kind: 'error', message: 'Não foi possível lançar. Nada foi gravado em dobro; tente de novo.' });
    }
  }

  async function confirm() {
    if (!launch) { setStep({ kind: 'done', message: 'Líquido não lançado. Ele continua só no histórico da folha.' }); return; }
    if (!accountId || !date) { setStep({ kind: 'error', message: 'Escolha a conta e a data do pagamento.' }); return; }
    savePref(uid, record.label, accountId, Number(date.slice(8, 10)));
    setStep({ kind: 'checking' });
    const { start, end } = matchWindow(date);
    const found = await listTransactionsInPeriodForDedupe(start, end, accountId);
    if (found.status !== 'complete') {
      setStep({ kind: 'error', message: 'Não foi possível conferir a conta agora. Nada foi lançado; tente de novo.' });
      return;
    }
    const decision = decideNetLaunch(record, found.rows);
    if (decision.kind === 'launched') setStep({ kind: 'done', message: 'Este líquido já está em Movimentações.' });
    else if (decision.kind === 'existing') setStep({ kind: 'existing', candidates: decision.candidates });
    else if (decision.kind === 'previous') setStep({ kind: 'previous', previous: decision.previous });
    else await create();
  }

  if (step.kind === 'done') return <p role="status" className="text-quantum-fgMuted">{step.message}</p>;
  if (step.kind === 'existing') {
    return <div className="space-y-2" role="group" aria-label="Crédito parecido já existe">
      <p>Já existe {step.candidates.length === 1 ? 'um crédito' : `${step.candidates.length} créditos`} de {format(record.net)} nesta conta perto dessa data:</p>
      <ul className="list-disc pl-5">
        {step.candidates.map(tx => <li key={tx.id}>{tx.date.split('-').reverse().join('/')} · {tx.description}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setStep({ kind: 'done', message: 'Mantido o crédito que já estava em Movimentações. Nada foi lançado.' })}
          className="rounded-lg border border-quantum-border px-3 py-2">É este pagamento (não lançar)</button>
        <button type="button" onClick={() => void create()} className="rounded-lg border border-quantum-border px-3 py-2">É outro, lançar mesmo assim</button>
      </div>
    </div>;
  }
  if (step.kind === 'previous') {
    return <div className="space-y-2" role="group" aria-label="Competência já lançada com outro valor">
      <p>O líquido desta competência já foi lançado com outro valor:</p>
      <ul className="list-disc pl-5">
        {step.previous.map(tx => <li key={tx.id}>{tx.date.split('-').reverse().join('/')} · {format((tx.value_cents ?? 0) as Centavos)}</li>)}
      </ul>
      <p className="text-quantum-fgMuted">Se esta folha é uma retificação, ajuste o valor daquele lançamento em Movimentações. Se é complementar ou 13º, lance como pagamento adicional.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setStep({ kind: 'done', message: 'Nada foi lançado. Ajuste o lançamento anterior em Movimentações, se for retificação.' })}
          className="rounded-lg border border-quantum-border px-3 py-2">É retificação (não lançar)</button>
        <button type="button" onClick={() => void create()} className="rounded-lg border border-quantum-border px-3 py-2">É pagamento adicional, lançar</button>
      </div>
    </div>;
  }
  const busy = step.kind === 'checking' || step.kind === 'saving';
  return <form className="space-y-2" onSubmit={e => { e.preventDefault(); void confirm(); }} aria-label="Lançar o líquido em Movimentações">
    <label className="flex items-start gap-2">
      <input type="checkbox" checked={launch} onChange={e => setLaunch(e.target.checked)} className="mt-1" />
      <span>Lançar o líquido de {format(record.net)} como entrada (Salário)</span>
    </label>
    {launch && <div className="flex flex-wrap gap-2">
      <label className="flex flex-col text-xs">Conta
        <select value={accountId} onChange={e => setAccountId(e.target.value)} className="rounded-lg border border-quantum-border px-2 py-2 text-sm" required>
          {usable.length === 0 && <option value="">Cadastre uma conta antes</option>}
          {usable.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col text-xs">Data do pagamento
        <input type="date" value={date} onChange={e => setDate(e.target.value)} className="rounded-lg border border-quantum-border px-2 py-2 text-sm" required />
      </label>
    </div>}
    {step.kind === 'error' && <p role="alert">{step.message}</p>}
    <button type="submit" disabled={busy} className="rounded-lg border border-quantum-border px-3 py-2">
      {step.kind === 'checking' ? 'Conferindo a conta…' : step.kind === 'saving' ? 'Lançando…' : 'Confirmar'}
    </button>
  </form>;
}
