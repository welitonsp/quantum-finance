import { useId, useState } from 'react';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import { annualPayrollPdf } from './annualPayrollPdf';
import { annualPayrollCsv, annualPayrollReport, formatPayrollReportMoney } from './annualPayrollReport';
import { earningTypeLabels, earningTypes, type EarningChoices, type EarningType } from './annualEarningsComposition';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

export default function AnnualPayrollReportPanel({ payroll, choices = {}, present }: {
  payroll: AnnualPayroll; choices?: EarningChoices;
  /** Meses com folha salva. Ausente: a ficha do PDF traz o ano inteiro. */
  present?: ReadonlySet<number>;
}) {
  const title = useId();
  const [month, setMonth] = useState<number | null>(null);
  const [nature, setNature] = useState<'all' | 'Provento' | 'Desconto'>('all');
  const [search, setSearch] = useState('');
  const [type, setType] = useState<EarningType | 'all'>('all');
  const [downloadError, setDownloadError] = useState(false);
  const filters = { month, nature, search, type };
  const { rows, gross, discounts, net, byType } = annualPayrollReport(payroll, filters, choices);
  const showsEarnings = rows.some(row => row.type !== null);
  const classified = Object.keys(choices).length > 0;
  const control = 'mt-1 block w-full rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-2 text-sm';
  const period = month === null ? payroll.year : `${annualMonths[month]} / ${payroll.year}`;
  function download(extension: 'csv' | 'pdf') {
    setDownloadError(false);
    let url: string | undefined;
    const link = document.createElement('a');
    try {
      const data = extension === 'pdf' ? annualPayrollPdf(payroll, filters, choices) : annualPayrollCsv(payroll, filters, choices);
      if (data === null) { setDownloadError(true); return; }
      const file = typeof data === 'string'
        ? new Blob(['\uFEFF', data], { type: 'text/csv;charset=utf-8' })
        : new Blob([data], { type: 'application/pdf' });
      url = URL.createObjectURL(file);
      link.href = url;
      link.download = `quantum-rubricas-${payroll.year}${month === null ? '' : '-' + String(month + 1).padStart(2, '0')}${type === 'all' ? '' : '-' + type}.${extension}`;
      document.body.appendChild(link);
      link.click();
    } catch {
      setDownloadError(true);
    } finally {
      link.remove();
      const objectUrl = url;
      if (objectUrl) window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    }
  }
  return <section aria-labelledby={title} className={`space-y-3 ${moduleCard} p-4`}>
    <h3 id={title} className="font-semibold">Relatório de rubricas</h3>
    <p className="text-sm text-quantum-fgMuted">Consulte os valores {present ? 'das folhas salvas' : 'da ficha'}, não os depósitos. Os subtotais abaixo refletem só as rubricas exibidas.</p>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">Competência do relatório
        <select className={control} value={month ?? 'all'} onChange={event => {
          const value = event.currentTarget.value;
          setMonth(value === 'all' ? null : Number(value));
          setDownloadError(false);
        }}>
          <option value="all">{present ? `Meses salvos (${present.size} de 12)` : 'Ano completo'}</option>
          {annualMonths.map((m, i) => (!present || present.has(i)) && <option value={i} key={m}>{m}</option>)}
        </select>
      </label>
      <label className="text-sm">Natureza da rubrica
        <select className={control} value={nature} onChange={event => {
          const value = event.currentTarget.value;
          setNature(value === 'Provento' || value === 'Desconto' ? value : 'all');
          setDownloadError(false);
        }}>
          <option value="all">Proventos e descontos</option>
          <option value="Provento">Proventos</option>
          <option value="Desconto">Descontos</option>
        </select>
      </label>
      <label className="text-sm">Tipo de provento no relatório
        <select className={control} value={type} onChange={event => {
          const value = event.currentTarget.value;
          setType(earningTypes.find(option => option === value) ?? 'all');
          setDownloadError(false);
        }}>
          <option value="all">Todos os tipos</option>
          {earningTypes.map(option => <option key={option} value={option}>{earningTypeLabels[option]}</option>)}
        </select>
      </label>
      <label className="text-sm">Buscar rubrica
        <input className={control} type="search" value={search} maxLength={100} placeholder="Código ou descrição"
          onChange={event => { setSearch(event.currentTarget.value); setDownloadError(false); }} />
      </label>
    </div>
    {!rows.length ? <p role="status" className="text-sm">Nenhuma rubrica com valor na ficha para esses filtros.</p> : <>
      <dl aria-label="Subtotais do recorte" className="grid gap-2 text-sm sm:grid-cols-3">
        <div><dt>Proventos do recorte</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(gross)}</dd></div>
        <div><dt>Descontos do recorte</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(discounts)}</dd></div>
        <div><dt>Diferença do recorte</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(net)}</dd></div>
      </dl>
      {showsEarnings && <dl aria-label="Proventos do recorte por tipo" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {earningTypes.map(option => <div key={option}>
          <dt>{earningTypeLabels[option]}</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(byType[option])}</dd>
        </div>)}
      </dl>}
      {showsEarnings && !classified && <p className="text-sm text-quantum-fgMuted">Para separar salário regular, extras e 13º, classifique os proventos em Composição dos proventos.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <caption className="text-left font-medium">{period} · {rows.length} {rows.length === 1 ? 'rubrica' : 'rubricas'}</caption>
          <thead><tr><th scope="col">Código</th><th scope="col">Rubrica</th><th scope="col">Natureza</th><th scope="col">Tipo</th><th scope="col">Valor</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={`${row.nature}:${row.code}:${index}`} className="border-t border-quantum-fgMuted/20">
            <td className="pr-2 tabular-nums">{row.code}</td><th scope="row" className="py-1 pr-2 font-normal">{row.description}</th>
            <td className="pr-2">{row.nature}</td><td className="pr-2">{row.type ? earningTypeLabels[row.type] : '—'}</td><td className="whitespace-nowrap tabular-nums">{formatPayrollReportMoney(BigInt(row.cents))}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    <button type="button" disabled={!rows.length} className={moduleSecondaryButton} onClick={() => download('csv')}>Baixar CSV do recorte</button>
    <button type="button" disabled={!rows.length} className={`ml-2 ${moduleSecondaryButton}`} onClick={() => download('pdf')}>Baixar PDF do recorte</button>
    <p className="text-sm text-quantum-fgMuted">Os arquivos incluem período, código, natureza, valor e tipo de provento das linhas exibidas. Não incluem descrição, nome, CPF nem o PDF original.</p>
    {downloadError && <p role="alert" className="text-sm">Não foi possível baixar o relatório. Tente novamente.</p>}
  </section>;
}
