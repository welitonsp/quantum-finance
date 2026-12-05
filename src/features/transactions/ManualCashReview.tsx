import { useEffect, useId, useState } from 'react';
import type { Account } from '../../shared/types/transaction';
import { evaluateManualCash, parseManualBRL, type ManualCashConfirmation } from '../home/model/manualCashConfirmation';

type Use = 'unknown' | 'daily-cash' | 'excluded';
interface Entry { use: Use; raw: string }

const empty: Entry = { use: 'unknown', raw: '' };
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const timeZone = 'America/Sao_Paulo';
const day = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone });
const timestamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone });
const fieldClass = 'min-h-11 rounded-lg border border-quantum-border bg-quantum-bg p-2 text-quantum-fg';

function isLiability(account: Account): boolean {
  return account.type === 'cartao' || account.type === 'divida';
}

/** Sessão local, sem persistência. A revisão é descartada na troca de conta/sessão. */
export default function ManualCashReview({
  accounts, revision,
}: { accounts: readonly Account[]; revision: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState(() => new Map<string, Entry>());
  const [attested, setAttested] = useState(false);
  const [receipt, setReceipt] = useState<{ cents: number; at: string } | null>(null);

  useEffect(() => {
    const reset = () => {
      setAttested(false);
      setReceipt(null);
      setEntries(new Map());
      setOpen(false);
    };
    const hide = () => { if (document.hidden) reset(); };
    window.addEventListener('offline', reset);
    window.addEventListener('pagehide', reset);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('offline', reset);
      window.removeEventListener('pagehide', reset);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  useEffect(() => {
    if (!receipt) return;
    // São Paulo: invalida na próxima mudança de data, sem usar o fuso do aparelho.
    const check = () => {
      if (day.format(new Date(receipt.at)) !== day.format(new Date())) {
        setAttested(false);
        setReceipt(null);
        setEntries(new Map());
        setOpen(false);
      }
    };
    const timer = window.setInterval(check, 1000);
    return () => window.clearInterval(timer);
  }, [receipt]);

  const source = accounts.map(account => {
    const entry = entries.get(account.id) ?? empty;
    return { account, entry, use: isLiability(account) ? 'excluded' as const : entry.use, cents: parseManualBRL(entry.raw) };
  });
  const canConfirm = source.some(x => x.use === 'daily-cash')
    && source.every(x => x.use === 'excluded' || (x.use === 'daily-cash' && x.cents !== null));

  function edit(accountId: string, entry: Entry) {
    setAttested(false);
    setReceipt(null);
    setEntries(previous => new Map(previous).set(accountId, entry));
  }

  return (
    <>
      <button type="button" className="min-h-11 font-semibold text-quantum-fg" aria-expanded={open} aria-controls={id}
        onClick={() => { setOpen(!open); setAttested(false); setReceipt(null); setEntries(new Map()); }}>
        {open ? 'Fechar conferência de saldo' : 'Conferir saldo disponível (teste local)'}
      </button>
      <div id={id} hidden={!open}>
        {open && <form className="space-y-4" onSubmit={event => {
          event.preventDefault();
          if (!canConfirm || !navigator.onLine || document.hidden) return;
          if (!attested) return;
          const now = new Date().toISOString();
          const confirmations: ManualCashConfirmation[] = source.flatMap(({ account, use, cents }) =>
            use === 'daily-cash' && cents !== null ? [{
              source: 'manual-statement', accountId: account.id, revision, observedAt: now, currency: 'BRL',
              excludesCredit: true, amount: { kind: 'available-after-holds', cents },
            }] : []);
          const result = evaluateManualCash({
            scope: { state: 'complete', accounts: source.map(({ account, use }) => ({ id: account.id, use, revision })) },
            confirmations, now, timeZone,
          });
          setReceipt(result.state === 'confirmed' ? { cents: result.cents, at: result.newestAt } : null);
        }}>
          <p className="text-sm text-quantum-fgMuted">
            Use apenas contas e valores fictícios nesta homologação. Informe o valor já disponível no banco,
            sem limite de crédito e já descontado de bloqueios. Esta conferência não altera lançamentos nem salva valores.
          </p>
          {source.map(({ account, entry, use }) => (
            <fieldset key={account.id} className="space-y-2 rounded-xl border border-quantum-border p-3">
              <legend className="break-all px-1">{account.name || 'Conta sem nome'}</legend>
              {isLiability(account) ? <p>Fora do caixa: cartão ou dívida.</p> : <>
                <label className="flex flex-col gap-1">Uso da conta
                  <select className={fieldClass} value={use} onChange={event =>
                    edit(account.id, { use: event.target.value as Use, raw: '' })}>
                    <option value="unknown">Selecione</option>
                    <option value="daily-cash">Caixa do dia a dia</option>
                    <option value="excluded">Reserva ou fora do caixa diário</option>
                  </select>
                </label>
                {use === 'daily-cash' && <label className="flex flex-col gap-1">Disponível no banco (R$)
                  <input className={fieldClass} type="text" inputMode="decimal" autoComplete="off" spellCheck={false}
                    maxLength={24} value={entry.raw} onChange={event => edit(account.id, { use, raw: event.target.value })}
                    placeholder="Ex.: 850,00" required />
                </label>}
              </>}
            </fieldset>
          ))}
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={attested} required className="mt-1"
              onChange={event => { setAttested(event.target.checked); setReceipt(null); }} />
            Classifiquei todas as contas do dia a dia e consultei agora os valores, sem incluir crédito.
          </label>
          <button className="btn-quantum-primary min-h-11 disabled:opacity-60" type="submit" disabled={!canConfirm || !attested}>
            Confirmar caixa
          </button>
          <p role="status" className="tabular-nums">
            {receipt ? `${brl.format(receipt.cents / 100)} disponíveis na conferência de ${timestamp.format(new Date(receipt.at))} (Brasília).` : 'Saldo não confirmado.'}
          </p>
        </form>}
      </div>
    </>
  );
}
