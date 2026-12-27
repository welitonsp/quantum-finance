import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { sources } from '../../../docs/tax/monitored-sources.json';
import readings from '../../../docs/tax/source-readings.json';

import { useState } from 'react';
import { readingStatus, type Reading } from './tax/readingStatus';

export default function SourceReadings() {
  const [now, setNow] = useState(() => Date.now());
  const published: Reading[] = readings;
  const rows = sources.map(source => ({
    ...source, reading: published.find(r => r.id === source.id && r.url === source.url),
  }));
  const failures = rows.filter(row => row.reading?.failed).length;
  const missing = rows.filter(row => !row.reading).length;
  return (
    <details onToggle={event => { if (event.currentTarget.open) setNow(Date.now()); }} aria-label="Fontes oficiais monitoradas" className={`${moduleCard} px-4 text-sm`}>
      <summary className="cursor-pointer py-3 font-medium">Fontes oficiais monitoradas</summary>
      <p>Últimos registros publicados nesta versão, em horário de Brasília. A leitura não confirma a vigência das regras nem altera o cálculo.</p>
      <p role="status" className="mt-2 font-medium">
        Fontes monitoradas: {rows.length}. Com falha na coleta publicada: {failures}. Sem registro: {missing}.
      </p>
      <ul className="divide-y divide-quantum-border">
        {rows.map(({ id, label, url, reading }) => (
          <li key={id} className="py-3">
            <a className="text-quantum-accent underline" href={url} target="_blank" rel="noopener noreferrer">{label}</a>
            <p className="text-quantum-fgMuted">{readingStatus(reading, now)}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
