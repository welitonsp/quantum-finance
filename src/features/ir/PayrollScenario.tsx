import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import { projectPayroll } from './tax/payrollForecast';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';
import type { ForecastBasis } from './tax/annualMemory';
import { computeAnnualAdjustment, type AnnualInput } from './tax/taxEngine';
import { toField, totalTax } from './annualDisplay';
import MemoryDownload from './MemoryDownload';

export default function PayrollScenario({ rows, current, inputClass }: {
  rows: NonNullable<PayrollTaxPrefill['forecastHistory']>;
  current: AnnualInput;
  inputClass: string;
}) {
  const last = rows[rows.length - 1]!;
  const [salary, setSalary] = useState(toField(last.regularCents));
  const [tax, setTax] = useState('');
  const [pension, setPension] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [extras, setExtras] = useState(false);
  const [incomeExtra, setIncomeExtra] = useState('');
  const [taxExtra, setTaxExtra] = useState('');
  const [pensionExtra, setPensionExtra] = useState('');
  const [saved, setSaved] = useState<ScenarioPoint[]>([]);
  const recurring = {
    taxableIncomeCents: parseBRLToCents(salary) ?? -1,
    withholdingCents: parseBRLToCents(tax) ?? -1,
    officialPensionCents: parseBRLToCents(pension) ?? -1,
  };
  const variable = extras ? {
    taxableIncomeCents: parseBRLToCents(incomeExtra) ?? -1,
    withholdingCents: parseBRLToCents(taxExtra) ?? -1,
    officialPensionCents: parseBRLToCents(pensionExtra) ?? -1,
  } : undefined;
  const projection = variable && variable.taxableIncomeCents <= 0
    ? null : projectPayroll(rows.length, rows, recurring, variable);
  const assumptions = { ...recurring, ...(variable ? { variable } : {}) };
  const matches = projection && projection.actual.taxableIncomeCents === current.taxableIncomeCents &&
    projection.actual.withholdingCents === current.withholdingCents &&
    projection.actual.officialPensionCents === current.officialPensionCents;
  const estimate = confirmed && projection && matches
    ? computeAnnualAdjustment({ ...current, ...projection.annual }) : null;
  const point = estimate?.status === 'complete' && estimate.best && projection ? {
    ...assumptions,
    balance: estimate.projectedTaxDueCents - estimate.projectedRefundCents,
  } : null;
  const difference = point && estimate?.complete && estimate.simplified
    ? Math.abs(totalTax(estimate.complete) - totalTax(estimate.simplified)) : 0;
  const duplicate = point && saved.some(item => item.taxableIncomeCents === point.taxableIncomeCents &&
    item.withholdingCents === point.withholdingCents && item.officialPensionCents === point.officialPensionCents &&
    item.variable?.taxableIncomeCents === point.variable?.taxableIncomeCents &&
    item.variable?.withholdingCents === point.variable?.withholdingCents &&
    item.variable?.officialPensionCents === point.variable?.officialPensionCents);
  const comparison = point && !duplicate ? [...saved, point] : saved;
  const balances = comparison.map(item => item.balance);
  const low = Math.min(...balances);
  const high = Math.max(...balances);
  const field = (label: string, value: string, update: (v: string) => void) => (
    <label className="block min-w-0">{label}
      <input className={inputClass} inputMode="decimal" value={value} onChange={e => {
        setConfirmed(false);
        update(e.target.value);
      }} />
    </label>
  );
  return (
    <details className="rounded-xl border border-quantum-border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Simular até dezembro de {current.calendarYear}</summary>
      <p className="my-2">A ficha cobre {rows.length} de 12 meses. Simule apenas se os meses restantes ainda não tiverem sido pagos. Confira o salário regular do último mês e informe os descontos mensais previstos para os {12 - rows.length} meses restantes. Use 0 quando não houver desconto.</p>
      <p>Sem repetir extras ou 13º. As outras deduções e antecipações mantêm os valores da tela. Nada será gravado.</p>
      <div className="my-3 grid gap-3 sm:grid-cols-3">
        {field('Salário tributável fixo por mês', salary, setSalary)}
        {field('IR retido previsto por mês', tax, setTax)}
        {field('Previdência oficial prevista por mês', pension, setPension)}
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={extras} onChange={event => {
          setConfirmed(false);
          setExtras(event.target.checked);
        }} />
        Incluir extras tributáveis previstos até dezembro
      </label>
      {extras && <fieldset className="my-2 space-y-2">
        <legend className="font-medium">Total futuro, contado uma vez</legend>
        <p>Some só os extras ainda não recebidos desta fonte. Exclua o 13º e valores já incluídos no salário mensal. Informe 0 nos descontos se não houver.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {field('Total de extras tributáveis', incomeExtra, setIncomeExtra)}
          {field('IR retido sobre os extras', taxExtra, setTaxExtra)}
          {field('Previdência oficial sobre os extras', pensionExtra, setPensionExtra)}
        </div>
      </fieldset>}
      {!projection ? <p>Preencha os valores em reais, sem sinal negativo.{extras && ' O total de extras deve ser positivo.'}</p>
        : !matches ? <p>Os valores da tela divergem da ficha. Confira renda, retenção e previdência antes de projetar.</p>
        : <>
          <p>Renda tributável da ficha {formatBRL(projection.actual.taxableIncomeCents)} + previsão {formatBRL(projection.future.taxableIncomeCents)} = {formatBRL(projection.annual.taxableIncomeCents)}.</p>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            Conferi a ficha e os valores previstos até dezembro
          </label>
          {estimate && <p role="status" className="font-medium">
            {estimate.status !== 'complete' || !estimate.best ? 'Há pendências na projeção. Confira os rendimentos antes de usar o saldo.'
              : estimate.projectedRefundCents ? <>Restituição no cenário de dezembro — {formatBRL(estimate.projectedRefundCents)}</>
              : estimate.projectedTaxDueCents ? <>Imposto a pagar no cenário de dezembro — {formatBRL(estimate.projectedTaxDueCents)}</>
              : 'Cenário de dezembro sem saldo a pagar ou restituir.'}
          </p>}
          {point && estimate?.best && difference > 0 && <p>
            Neste cenário, o modelo {estimate.best.model === 'complete' ? 'completo' : 'simplificado'} reduz o imposto
            em {formatBRL(difference)} em relação ao outro modelo. Confira os comprovantes antes de escolher.
          </p>}
          {point && point.balance > 0 && rows.length < 12 && <p className="rounded-lg border border-quantum-accent/40 p-3">
            <strong>Próximo passo do cenário confirmado.</strong>{' '}
            Para cobrir esse saldo, reserve {formatBRL(Math.ceil(point.balance / (12 - rows.length)))} por mês
            nos {12 - rows.length} meses projetados. Recalcule após cada pagamento. A reserva se baseia no cenário, com renda observada e hipóteses até dezembro.
          </p>}
          {estimate?.status === 'blocked' && <p>Revise o total anual de todas as fontes e as exclusões antes de planejar com esse cenário.</p>}
          {point && estimate && <MemoryDownload result={estimate} pending={[]} forecast={{ months: rows.length, ...assumptions }} />}
          {point && !duplicate && saved.length < 2 && <button type="button"
            className="min-h-11 font-medium text-quantum-accent underline" onClick={() => setSaved([...saved, point])}>
            Manter cenário para comparar
          </button>}
        </>}
      {saved.length > 0 && <section aria-label="Comparação de cenários" className="mt-2 space-y-2 border-t border-quantum-border pt-3">
        <p>Altere os valores mensais acima e confirme para comparar. Os cenários ficam só nesta tela e são descartados ao alterar os dados do ajuste.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {comparison.map((item, i) => (
            <div key={i} className="min-w-0 rounded-lg border border-quantum-border p-3 [overflow-wrap:anywhere]">
              <strong>{i === saved.length ? 'Atual' : `Cenário ${i + 1}`}</strong>
              <p>Valores mensais previstos</p>
              <p>Salário {formatBRL(item.taxableIncomeCents)}</p>
              <p>IR retido {formatBRL(item.withholdingCents)}</p>
              <p>Previdência {formatBRL(item.officialPensionCents)}</p>
              {item.variable && <p>Extras no período {formatBRL(item.variable.taxableIncomeCents)} · IR {formatBRL(item.variable.withholdingCents)} · previdência {formatBRL(item.variable.officialPensionCents)}</p>}
              <p className="mt-1 font-medium">{scenarioBalance(item.balance)}</p>
              {i < saved.length && <button type="button" className="min-h-11 underline"
                onClick={() => setSaved(saved.filter((_, index) => index !== i))}>Remover cenário {i + 1}</button>}
            </div>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {comparison.length > 1 && <>
            <p>Saldos simulados entre {scenarioBalance(low)} e {scenarioBalance(high)}.</p>
            {low < 0 && high > 0 && (
              <p className="mt-2 font-medium text-[var(--q-badge-warning-fg)]">
                Um cenário indica restituição e outro, imposto a pagar. Antes de contar com a restituição,
                confira o salário, os extras, a previdência e o IR retido no próximo contracheque.
              </p>
            )}
          </>}
        </div>
      </section>}
    </details>
  );
}

type ScenarioPoint = {
  variable?: ForecastBasis['variable'];
  taxableIncomeCents: number;
  withholdingCents: number;
  officialPensionCents: number;
  balance: number;
};

function scenarioBalance(cents: number) {
  if (!cents) return 'saldo zero';
  return formatBRL(Math.abs(cents)) + (cents > 0 ? ' a pagar' : ' a restituir');
}
