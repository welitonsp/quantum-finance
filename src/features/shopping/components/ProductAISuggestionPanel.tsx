import { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { PRODUCT_AI_ENABLED, buildProductAiRows, requestProductAiSuggestions, type ProductAiSuggestion } from '../lib/productAiClient';

interface Props {
  /** Descrições ainda sem família, dos itens selecionados na revisão. */
  descriptions: readonly string[];
}

/** Sugestões em memória da revisão, sem modificar itens nem gravar registros.
 * Nenhum envio antes do usuário clicar no botão com a finalidade explícita. */
export default function ProductAISuggestionPanel({ descriptions }: Props) {
  const [sent, setSent] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<Array<ProductAiSuggestion & { description: string }>>([]);
  const [loading, setLoading] = useState(false);
  const inFlight = useRef(false);
  const rows = buildProductAiRows(descriptions, sent);
  if (!PRODUCT_AI_ENABLED || (!rows.length && !suggestions.length && !sent.length)) return null;

  const suggest = async () => {
    if (inFlight.current || !rows.length) return;
    inFlight.current = true;
    setLoading(true);
    try {
      const results = await requestProductAiSuggestions(rows);
      const byId = new Map(rows.map(row => [row.id, row.description]));
      setSent(previous => [...previous, ...rows.map(row => row.description)]);
      setSuggestions(previous => [...previous, ...results.flatMap(result => {
        const description = byId.get(result.id);
        return description ? [{ ...result, description }] : [];
      })]);
      if (!results.length) toast('A IA não retornou sugestões válidas. Os itens continuam pendentes.');
    } catch {
      toast.error('IA indisponível ou não autorizada. A revisão local continua normalmente.');
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  return (
    <section aria-label="Sugestões de classificação por IA" className="rounded-lg border border-quantum-border p-3 text-sm space-y-2">
      <h3 className="font-medium text-quantum-fg">Sugestões por IA (opcional)</h3>
      <p className="text-xs text-quantum-muted">Ao solicitar, apenas as descrições do lote selecionado serão enviadas ao provedor de IA. Nomes de produtos podem revelar hábitos pessoais. Não serão enviados dados fiscais, loja, preços, identificadores do usuário nem o documento. Nada será gravado automaticamente.</p>
      {rows.length > 0 && (
        <>
          <details>
            <summary className="text-xs text-quantum-fg cursor-pointer">Conferir as {rows.length} descrições do lote antes de enviar</summary>
            <ul className="pl-4 text-xs text-quantum-muted mt-1 space-y-1">
              {rows.map(row => <li key={row.id}>{row.description}</li>)}
            </ul>
          </details>
          <button type="button" disabled={loading} onClick={() => void suggest()}
            className="px-3 py-2 rounded-lg border border-quantum-border text-xs text-quantum-fg disabled:opacity-50">
            {loading ? 'Consultando IA…' : 'Autorizar envio e sugerir famílias'}
          </button>
        </>
      )}
      {sent.length > 0 && <p className="text-xs text-quantum-muted">{sent.length} descrições analisadas nesta revisão. {suggestions.length} sugestões válidas; casos sem resposta permanecem pendentes.</p>}
      {suggestions.length > 0 && (
        <ul className="divide-y divide-quantum-border">
          {suggestions.map(suggestion => (
            <li key={suggestion.description} className="py-2">
              <p className="text-xs text-quantum-muted">{suggestion.description}</p>
              <p className="text-xs text-quantum-fg">{suggestion.family} · {suggestion.category} (sugestão não confirmada)</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
