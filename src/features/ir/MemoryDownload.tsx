import { annualMemory, type ForecastBasis } from './tax/annualMemory';
import type { AnnualResult } from './tax/taxEngine';

export default function MemoryDownload({ result, pending, forecast }: {
  result: AnnualResult;
  pending: string[];
  forecast?: ForecastBasis;
}) {
  const download = () => {
    const content = annualMemory(result, pending, forecast);
    if (!content) return;
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'irpf-' + result.calendarYear + (forecast ? '-cenario' : '-ajuste') + '.txt';
    try {
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  return (
    <div className="my-2 text-sm">
      <button type="button" className="min-h-11 font-medium text-quantum-accent underline" onClick={download}>
        {forecast ? 'Baixar cenário confirmado (TXT)' : 'Baixar ajuste informado (TXT)'}
      </button>
      <p>O arquivo contém valores financeiros dos dois modelos, avisos e fontes. Guarde em local seguro.</p>
    </div>
  );
}
