import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { sources } from '../../../docs/tax/monitored-sources.json';
import readings from '../../../docs/tax/source-readings.json';

import { useState } from 'react';
import { readingStatus, type Reading } from './tax/readingStatus';

export default function SourceReadings() {
  const [now, setNow] = useState(() => Date.now());
  const published: Reading[] = readings;
  return (
    <details onToggle={event => { if (event.currentTarget.open) setNow(Date.now()); }} aria-label="Fontes oficiais monitoradas" className={`${moduleCard} px-4 text-sm`}>
      <summary className="cursor-pointer py-3 font-medium">Fontes oficiais monitoradas</summary>
      <p>Últimos registros publicados nesta versão, em horário de Brasília. A leitura não confirma a vigência das regras nem altera o cálculo.</p>
      <ul className="divide-y divide-quantum-border">
        {sources.map(({ id, label, url }) => (
          <li key={id} className="py-3">
            <a className="text-quantum-accent underline" href={url} target="_blank" rel="noopener noreferrer">{label}</a>
            <p className="text-quantum-fgMuted">{readingStatus(published.find(r => r.id === id && r.url === url), now)}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
