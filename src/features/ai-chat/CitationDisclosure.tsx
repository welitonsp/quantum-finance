import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

import type { CitationTransaction } from './chatContext';

export function CitationDisclosure({ citations }: { citations: CitationTransaction[] }) {
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="mt-2 text-xs"
    >
      <summary className="cursor-pointer select-none flex items-center gap-1.5 text-quantum-fgMuted hover:text-quantum-accent transition-colors list-none">
        <span className="text-base leading-none">📊</span>
        <span>Baseado em {citations.length} transaç{citations.length === 1 ? 'ão' : 'ões'}</span>
        <ChevronDown
          className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </summary>
      <div className="mt-2 space-y-1 pl-1 border-l-2 border-quantum-accent/20 ml-1">
        {citations.map((c, i) => (
          <div key={`${c.id}-${i}`} className="flex items-start gap-2 text-quantum-fgMuted">
            <span className={`mt-0.5 w-1.5 h-1.5 rounded-full shrink-0 ${c.type === 'entrada' || c.type === 'receita' ? 'bg-quantum-accent' : 'bg-red-400'}`} />
            <div className="min-w-0">
              <span className="text-quantum-fg font-medium truncate block">{c.description}</span>
              <span>{c.category} · {c.date} · {c.valueBRL}</span>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
