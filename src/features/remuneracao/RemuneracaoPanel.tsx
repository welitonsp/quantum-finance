import { useId, useRef, useState, type ChangeEvent } from 'react';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { fromCentavos, type Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const format = (value: Centavos) => brl.format(fromCentavos(value));

function Reader() {
  const inputId = useId();
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<
    { type: 'idle' | 'loading' } | { type: 'error'; message: string } | { type: 'ready'; preview: RhnetPreview }
  >({ type: 'idle' });

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Não manter o objeto File no input após a seleção.
    event.target.value = '';
    if (!file) return;
    const current = ++request.current;
    setState({ type: 'loading' });
    try {
      const { readRhnetPayslip, RhnetReadError } = await import('./readRhnetPayslip');
      try {
        const preview = await readRhnetPayslip(file);
        if (request.current === current) setState({ type: 'ready', preview });
      } catch (error) {
        if (request.current === current) {
          setState({ type: 'error', message: error instanceof RhnetReadError ? error.message : 'Não foi possível ler o PDF.' });
        }
      }
    } catch {
      if (request.current === current) setState({ type: 'error', message: 'Não foi possível abrir o leitor. Tente novamente.' });
    }
  }

  function clear() {
    request.current++;
    setState({ type: 'idle' });
    input.current?.focus();
  }

  const preview = state.type === 'ready' ? state.preview : null;
  return <>
    <label htmlFor={inputId} className="block text-sm font-medium">Selecionar contracheque em PDF</label>
    <input ref={input} id={inputId} type="file" accept="application/pdf,.pdf" onChange={read} className="mt-2 block max-w-full text-sm" />
    {state.type === 'loading' && <p role="status">Conferindo as páginas do PDF…</p>}
    {state.type === 'error' && <p role="alert" className="mt-2 text-sm text-quantum-fg">{state.message}</p>}
    {state.type !== 'idle' && <button type="button" onClick={clear} className="mt-3 rounded border border-quantum-fgMuted px-3 py-2 text-sm">
      Limpar conferência
    </button>}
    {preview && <div className="mt-4 space-y-4">
      <p role="status" className="text-sm font-medium">Totais conferidos até o centavo.</p>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <div><dt>Competência</dt><dd>{preview.reference.split('-').reverse().join('/')}</dd></div>
        <div><dt>Bruto</dt><dd className="tabular-nums">{format(preview.gross)}</dd></div>
        <div><dt>Descontos</dt><dd className="tabular-nums">{format(preview.discounts)}</dd></div>
        <div><dt>Líquido</dt><dd className="tabular-nums">{format(preview.net)}</dd></div>
      </dl>
      <ul aria-label="Rubricas conferidas" className="divide-y divide-quantum-fgMuted/20 text-sm">
        {preview.items.map((item, index) => <li key={`${item.code}-${index}`} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{item.description} <span className="text-quantum-fgMuted">({item.nature}{item.quantity ? ` · ${item.quantity}` : ''})</span></span>
          <span className="tabular-nums">{format(item.cents)}</span>
        </li>)}
      </ul>
    </div>}
  </>;
}

export default function RemuneracaoPanel({ uid }: { uid: string }) {
  const { isPrivacyMode } = usePrivacy();
  const heading = useId();
  return <section aria-labelledby={heading} className="space-y-3 rounded-xl border border-quantum-fgMuted/25 p-4 text-quantum-fg">
    <h2 id={heading} className="text-base font-semibold">Remuneração</h2>
    <p className="text-sm text-quantum-fgMuted">Confira o PDF do RHNet neste dispositivo. Nada é salvo ou lançado em Movimentações nesta etapa.</p>
    {isPrivacyMode ? <p className="text-sm">A conferência fica oculta no modo privacidade.</p> : <Reader key={uid} />}
  </section>;
}
