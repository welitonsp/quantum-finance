import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { getTransactionOriginLabel } from '../../utils/transactionUtils';
import { checkIntegrity } from '../../shared/services/supabase/integritySealSupabase';
import { sealMatches, type SealNumber, type SealPart, type SealResult } from '../../lib/integritySeal';
import { moduleCard, modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';

const PAGE = 50;
const brDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

/** Refaz os números do app a partir dos lançamentos e mostra de onde cada um vem. */
export default function IntegrityCheck({ uid }: { uid: string }) {
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'error' } | { status: 'done'; result: SealResult; at: Date }>({ status: 'idle' });

  const run = async () => {
    setState({ status: 'loading' });
    try {
      const result = await checkIntegrity(uid);
      setState({ status: 'done', result, at: new Date() });
    } catch {
      setState({ status: 'error' });
    }
  };

  const result = state.status === 'done' ? state.result : null;
  const wrong = result?.numbers.filter(n => !sealMatches(n)).length ?? 0;
  const ok = result !== null && wrong === 0 && result.invalidCount === 0;

  return (
    <section aria-labelledby="seal-heading" className={`${moduleCard} p-5 space-y-4`} data-testid="selo-integridade">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          <h2 id="seal-heading" className="text-sm font-semibold text-quantum-fg">Selo de Integridade</h2>
          <p className="mt-0.5 text-xs text-quantum-fgMuted">
            Refaz seus saldos e os totais do mês, lançamento por lançamento, e compara com o que o app mostra. Só lê, não muda nada.
          </p>
        </div>
        <button type="button" onClick={() => void run()} disabled={state.status === 'loading'} className={modulePrimaryButton}>
          {state.status === 'loading' ? 'Conferindo…' : result ? 'Conferir de novo' : 'Conferir meus números'}
        </button>
      </div>

      <div role="status">
        {state.status === 'error' && <p className="text-sm text-quantum-red">Não foi possível conferir agora. Tente de novo em instantes.</p>}
        {state.status === 'done' && result && (
          <div className="flex items-start gap-2">
            {ok
              ? <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              : <AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />}
            <div className="min-w-0">
              <p className="text-sm font-semibold text-quantum-fg">
                {wrong === 0
                  ? `${plural(result.numbers.length, 'número conferido e certo', 'números conferidos, todos batem')} ao centavo`
                  : `${wrong} de ${result.numbers.length} números não ${wrong === 1 ? 'bate' : 'batem'}`}
              </p>
              <p className="text-xs text-quantum-fgMuted">
                {plural(result.transactionCount, 'lançamento lido', 'lançamentos lidos')} às {state.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.
                {result.invalidCount > 0 && ` ${plural(result.invalidCount, 'lançamento está sem valor e ficou', 'lançamentos estão sem valor e ficaram')} fora das somas.`}
              </p>
            </div>
          </div>
        )}
      </div>

      {result && (
        <>
          <ul className="grid gap-x-8 lg:grid-cols-2">
            {result.numbers.map(n => <NumberRow key={n.id} number={n} />)}
          </ul>
          <p className="text-xs text-quantum-fgMuted">
            Bater significa que nenhum lançamento se perdeu na soma. Se faltar importar um extrato, só o saldo do banco mostra: confira o mês em Contas.
            {result.informedAccounts.length > 0 && ` O valor de ${result.informedAccounts.join(', ')} é o saldo que você informa, por isso fica fora desta conta.`}
          </p>
        </>
      )}
    </section>
  );
}

function NumberRow({ number }: { number: SealNumber }) {
  const [open, setOpen] = useState(false);
  const matches = sealMatches(number);
  const id = `selo-${number.id}`;
  return (
    <li className="border-t border-quantum-border/60">
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(v => !v)}
        className="flex min-h-11 w-full items-center gap-3 py-2.5 text-left">
        {matches
          ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-400" />
          : <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-400" />}
        <span className="min-w-0 flex-1">
          <span className="block break-words text-sm text-quantum-fg">{number.label}</span>
          <span className="block text-xs text-quantum-fgMuted">
            {matches ? 'Bate' : `Diferença de ${formatBRL(number.shownCents - number.rebuiltCents)}`}
            {number.origins.length > 0 && ` · ${number.origins.map(o => `${o.label} ${o.count}`).join(', ')}`}
          </span>
        </span>
        <span className="shrink-0 font-mono text-sm text-quantum-fg">{formatBRL(number.shownCents)}</span>
        <ChevronDown aria-hidden="true" className={`h-4 w-4 shrink-0 text-quantum-fgMuted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={id} className="space-y-1 pb-3 pl-7">
          {number.parts.length === 0 && <p className="text-xs text-quantum-fgMuted">Nenhum lançamento.</p>}
          {number.parts.map(p => <Part key={p.label} part={p} />)}
          <p className="flex justify-between gap-3 border-t border-quantum-border/60 pt-2 text-xs font-semibold text-quantum-fg">
            <span>Refeito agora</span><span className="font-mono">{formatBRL(number.rebuiltCents)}</span>
          </p>
          {number.statement !== undefined && <Statement proof={number.statement} />}
        </div>
      )}
    </li>
  );
}

function Statement({ proof }: { proof: SealNumber['statement'] }) {
  if (!proof) return <p className="text-xs text-quantum-fgMuted">Ainda sem saldo de extrato informado. Use «Conferir o mês» em Contas para ligar este número ao banco.</p>;
  return (
    <p className={`text-xs ${proof.diffCents === 0 ? 'text-quantum-fgMuted' : 'text-amber-400'}`}>
      {proof.diffCents === 0
        ? `Igual ao extrato do banco em ${brDate(proof.date)}.`
        : `Em ${brDate(proof.date)}, o extrato do banco era ${formatBRL(Math.abs(proof.diffCents))} ${proof.diffCents > 0 ? 'maior' : 'menor'} que o app.`}
    </p>
  );
}

function Part({ part }: { part: SealPart }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  if (part.entries.length === 0) {
    return <p className="flex justify-between gap-3 py-1.5 text-xs text-quantum-fg"><span>{part.label}</span><span className="font-mono">{formatBRL(part.cents)}</span></p>;
  }
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-xs text-quantum-fg">
        <span className="min-w-0 break-words underline decoration-quantum-border underline-offset-4">
          {part.label} · {plural(part.entries.length, 'lançamento', 'lançamentos')}
        </span>
        <span className="shrink-0 font-mono">{formatBRL(part.cents)}</span>
      </button>
      {open && (
        <>
          <ul className="mb-2 border-l border-quantum-border pl-3">
            {part.entries.slice(0, shown).map(({ tx, cents }) => (
              <li key={tx.id} className="flex justify-between gap-3 py-1 text-xs">
                <span className="min-w-0 break-words text-quantum-fgMuted">
                  {brDate(String(tx.date ?? ''))} · <span className="text-quantum-fg">{tx.description}</span> · {getTransactionOriginLabel(tx)}
                </span>
                <span className="shrink-0 font-mono text-quantum-fg">{formatBRL(cents)}</span>
              </li>
            ))}
          </ul>
          {part.entries.length > shown && (
            <button type="button" onClick={() => setShown(v => v + 200)} className="min-h-11 text-xs font-semibold text-quantum-accent">
              Mostrando {shown} de {part.entries.length}. Ver mais
            </button>
          )}
        </>
      )}
    </div>
  );
}
