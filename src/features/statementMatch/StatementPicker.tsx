import { useEffect, useId, useState } from 'react';
import { Search } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { searchStatement, type PaymentCandidate } from './statementSearch';

/** O lançamento escolhido, 'nenhum' (não está no extrato) ou null (ainda não disse). */
export type StatementChoice = PaymentCandidate | 'nenhum' | null;

/** Quem tocou em procurar já pode digitar. */
const focusOnOpen = (input: HTMLInputElement | null) => input?.focus();

const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function Option({ name, item, checked, onChoose }: { name: string; item: PaymentCandidate; checked: boolean; onChoose: (item: PaymentCandidate) => void }) {
  return (
    <label className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm text-quantum-fg ${checked ? 'bg-quantum-accentDim' : ''}`}>
      <input type="radio" name={name} checked={checked} onChange={() => onChoose(item)} className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.description}<span className="block text-xs text-quantum-fgMuted">{dayMonth(item.date)}</span></span>
      <span className="shrink-0 font-semibold tabular-nums">{formatBRL(item.valueCents)}</span>
    </label>
  );
}

/**
 * Escolha do pagamento no extrato: primeiro os que combinam com o valor, depois a
 * busca por nome ou valor em tudo o que saiu no período e ainda não pagou nada.
 */
export function StatementPicker({ suggestions, loading = false, choice, onChoose, from, until, noneLabel }: {
  suggestions: readonly PaymentCandidate[];
  /** Ainda procurando os que combinam. */
  loading?: boolean;
  choice: StatementChoice;
  onChoose: (choice: StatementChoice) => void;
  from: string;
  until: string;
  noneLabel: string;
}) {
  const name = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ key: string; items: PaymentCandidate[]; failed: boolean } | null>(null);
  const key = `${from}|${until}|${text.trim()}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(() => {
      searchStatement({ from, until, text }).then(
        items => { if (active) setResult({ key, items, failed: false }); },
        () => { if (active) setResult({ key, items: [], failed: true }); },
      );
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [open, from, until, text, key]);

  const chosen = choice !== null && choice !== 'nenhum' ? choice : null;
  const top = chosen && !suggestions.some(s => s.id === chosen.id) ? [...suggestions, chosen] : suggestions;
  const current = result?.key === key ? result : null;
  const found = (current?.items ?? []).filter(item => !top.some(t => t.id === item.id));

  return (
    <fieldset className="min-w-0 space-y-1 rounded-xl border border-quantum-border p-3">
      <legend className="px-1 text-sm font-medium text-quantum-fg">Qual lançamento do extrato é este pagamento?</legend>
      {top.length === 0 && <p className="px-2 text-sm text-quantum-fgMuted">{loading ? 'Procurando no extrato...' : 'Nenhum lançamento parecido foi achado.'}</p>}
      {top.map(item => <Option key={item.id} name={name} item={item} checked={chosen?.id === item.id} onChoose={onChoose} />)}
      {top.length > 0 && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 px-2 text-sm text-quantum-fg">
          <input type="radio" name={name} checked={choice === 'nenhum'} onChange={() => onChoose('nenhum')} className="h-4 w-4 shrink-0" />
          {noneLabel}
        </label>
      )}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}
          className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
          <Search className="h-4 w-4" aria-hidden="true" /> Procurar no extrato
        </button>
      ) : (
        <div className="space-y-1 border-t border-quantum-border pt-3">
          <input ref={focusOnOpen} type="search" value={text} onChange={e => setText(e.target.value)} aria-label="Procurar no extrato por nome ou valor"
            onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
            placeholder="Nome ou valor, como PIX ou 499,26"
            className="min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-bg px-3 text-base text-quantum-fg sm:text-sm" />
          <p role="status" className="px-2 text-xs text-quantum-fgMuted">
            {!current ? 'Procurando...'
              : current.failed ? 'Não deu para ler o extrato. Tente de novo.'
              : found.length === 0 ? `Nenhuma ${top.length > 0 ? 'outra ' : ''}saída livre de ${dayMonth(from)} a ${dayMonth(until)}${text.trim() ? ' com esse nome ou valor' : ''}.`
              : `Saídas de ${dayMonth(from)} a ${dayMonth(until)} que ainda não pagaram nenhuma conta ou dívida.`}
          </p>
          {found.length > 0 && (
            <div className="max-h-56 overflow-y-auto">
              {found.map(item => <Option key={item.id} name={name} item={item} checked={false} onChoose={onChoose} />)}
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
