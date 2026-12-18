import { useId, useState } from 'react';
import { Tag, X } from 'lucide-react';
import { addTags, isSystemTag, MAX_TAG_LENGTH, MAX_TAGS, removeTag } from './tagUtils';

interface Props {
  tags: string[];
  onChange: (tags: string[]) => void;
  disabled?: boolean;
}

const MESSAGES = {
  duplicate: 'Essa etiqueta já está no lançamento.',
  full: `Cada lançamento aceita até ${MAX_TAGS} etiquetas.`,
} as const;

/**
 * Campo de etiquetas: digite e aperte Enter (ou vírgula) para acrescentar.
 * Serve como subcategoria livre, por exemplo "viagem", "carro" ou "isento".
 */
export default function TagInput({ tags, onChange, disabled = false }: Props) {
  const inputId = useId();
  const hintId = useId();
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState('');

  const commit = (raw: string) => {
    const result = addTags(tags, raw);
    if (result.ok) {
      onChange(result.tags);
      setDraft('');
      setMessage('');
    } else if (result.reason !== 'empty') {
      setMessage(MESSAGES[result.reason]);
      if (result.reason === 'duplicate') setDraft('');
    }
  };

  return (
    <div className="space-y-2">
      <label htmlFor={inputId} className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted">
        <Tag className="w-3.5 h-3.5" aria-hidden="true" />
        Etiquetas <span className="font-normal">(opcional)</span>
      </label>

      {tags.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Etiquetas do lançamento">
          {tags.map(tag => {
            const locked = isSystemTag(tag);
            return (
              <li
                key={tag}
                className="inline-flex items-center gap-1 rounded-md border border-quantum-border bg-quantum-bgSecondary px-2 py-0.5 text-[11px] font-semibold text-quantum-fg"
              >
                #{tag}
                {!locked && (
                  <button
                    type="button"
                    onClick={() => { onChange(removeTag(tags, tag)); setMessage(''); }}
                    disabled={disabled}
                    className="rounded text-quantum-fgMuted hover:text-quantum-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent/60"
                    aria-label={`Tirar etiqueta ${tag}`}
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <input
        id={inputId}
        type="text"
        value={draft}
        disabled={disabled || tags.length >= MAX_TAGS}
        maxLength={MAX_TAG_LENGTH * 4}
        placeholder="Ex.: viagem, carro, isento"
        aria-describedby={hintId}
        onChange={e => {
          const value = e.target.value;
          if (value.includes(',')) commit(value);
          else { setDraft(value); setMessage(''); }
        }}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); commit(draft); }
          else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
            const last = tags[tags.length - 1];
            if (last && !isSystemTag(last)) onChange(removeTag(tags, last));
          }
        }}
        onBlur={() => { if (draft.trim()) commit(draft); }}
        className="input-quantum w-full disabled:opacity-60"
      />
      <p id={hintId} className="text-[11px] text-quantum-fgMuted">
        {message || 'Aperte Enter para acrescentar. A busca da Movimentação também encontra pelas etiquetas.'}
      </p>
    </div>
  );
}
