import MonthBars from './MonthBars';
import { annualMonths } from './parseRhnetAnnual';
import MonthlyImpact from './MonthlyImpact';
import { CalendarDays, Calculator } from 'lucide-react';
import { Amount } from './PayControls';
import { useState, type ReactNode } from 'react';
import { formatBRL as brl } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import { monthLabel } from './payrollDisplay';
import { inspectPay, installmentPlan, moneyInput, monthAfter, salaryScenario } from './payInsights';

const signed = (v: number) => (v > 0 ? '+' : '') + brl(v);

function PayHistoryChart({ current, prior, months }: { current: RhnetPreview; prior: RhnetPreview[]; months: number }) {
  const [selected, select] = useState(months - 1);
  const recent = Array.from({ length: months }, (_, i) => {
    const ref = monthAfter(current.reference, i + 1 - months);
    const sheet = ref === current.reference ? current : prior.find(p => p.reference === ref);
    const caption = monthLabel(ref) + ' · ' + (sheet ? brl(sheet.net) : 'sem folha');
    return { label: annualMonths[Number(ref.slice(5)) - 1]!, net: sheet?.net, caption, description: 'Consultar ' + caption };
  });
  return <figure className="pay-trend">
    <figcaption className="mb-2 flex flex-wrap justify-between gap-x-2 text-xs text-quantum-fgMuted">
      <span>Líquido na folha</span>
      <strong aria-live="polite" className="tabular-nums text-quantum-fg">{recent[selected]?.caption}</strong>
    </figcaption>
    <MonthBars points={recent} selected={selected} select={select} previewOnFocus />
  </figure>;
}

export function HistoryInsights({ current, prior }: { current: RhnetPreview; prior: RhnetPreview[] }) {
  const [months, setMonths] = useState(6);
  const [extras, setExtras] = useState('');
  const { count, alerts, sample, next, error } = inspectPay(current, prior, months);
  const extra = moneyInput(extras || '0');
  const [expanded, setExpanded] = useState(false);
  return <>
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h4 className="text-base font-semibold">Líquido previsto</h4>
        <span className="text-xs text-quantum-fgMuted">Para {monthLabel(monthAfter(current.reference, 1))}</span>
        {next && <p className="mt-1 text-2xl font-semibold tracking-tight text-quantum-accent tabular-nums">
          {extra === null ? 'Revise os extras' : brl(next.net + extra)}
        </p>}
      </div>
      <select aria-label="Histórico da mesma fonte" className="min-h-11 rounded-xl border border-quantum-border bg-quantum-card px-2"
        value={months} onChange={e => setMonths(Number(e.target.value))}>
        {[3, 6, 12].map(n => <option key={n} value={n}>{n} meses</option>)}
      </select>
    </div>
    {next ? <p className="text-xs text-quantum-fgMuted">Base de {sample} folhas. Não inclui AC4, 13º, férias e outros extras: some-os em «Extras». Sem recalcular impostos ou antecipar o fim de parcelas.</p>
      : <p className="text-quantum-fgMuted">{sample < 3
        ? `${sample} de 3 folhas necessárias para estimar o próximo pagamento.`
        : 'Não foi possível estimar o líquido com as rubricas recorrentes deste período.'}</p>}
    {sample > 1 && <PayHistoryChart key={current.reference + ':' + months} current={current} prior={prior} months={months} />}
    {count >= 3 && (
      alerts.length ? <div>
        <h4 className="font-semibold">Impacto no líquido em relação à mediana</h4>
        {alerts.slice(0, expanded ? alerts.length : 1).map((a, i) =>
          <p key={i} className="flex flex-wrap justify-between gap-1 pt-1">
            <span>{a.label} · {a.message}</span><strong className={a.delta < 0 ? 'text-quantum-red' : 'text-quantum-accent'}>{signed(a.delta)}</strong>
          </p>)}
        {alerts.length > 1 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="min-h-11 font-semibold text-quantum-accent">{expanded ? 'Mostrar menos' : 'Ver todas as mudanças (' + alerts.length + ')'}</button>}
      </div> : <p>Nenhuma mudança acima dos critérios de revisão.</p>)}
    <details className="border-t border-quantum-border">
      <summary className="cursor-pointer py-3 font-medium text-quantum-accent">{next ? 'Ajustar extras e conferir previsão' : 'Como funciona a previsão'}</summary>
      <div className="space-y-2">
        <p>{count} de {months} folhas anteriores disponíveis. A previsão inclui o mês atual e precisa de três folhas com renda recorrente. A comparação com o padrão usa três ou mais folhas anteriores. Meses sem folha aparecem com um traço e ficam fora da análise.</p>
        {next && <>
          <Amount label="Extras líquidos confirmados (R$)" value={extras} change={setExtras} />
          <p>Bruto recorrente {brl(next.gross)} menos descontos habituais de {brl(next.discounts)}. Confira descontos ligados a extras.</p>
          {next.regular.map(l => <p key={l.id}>{l.item.description} · {l.item.nature} · {brl(l.typical)}</p>)}
        </>}
        {error !== null && <p>O líquido atual ficou {signed(error)} em relação à estimativa feita com os meses anteriores.</p>}
        <p>Usamos a mediana de cada rubrica presente em pelo menos dois terços das folhas. Benefícios seguem a mesma frequência mínima. Excluímos valores variáveis, eventuais e 13º. A mudança deve alcançar o maior entre R$ 10, 10% e três desvios absolutos medianos. Também indicamos descontos novos e rubricas recorrentes ausentes.</p>
      </div>
    </details>
  </>;
}

function Raise({ sheet }: { sheet: RhnetPreview }) {
  const [base, setBase] = useState('');
  const [percent, setPercent] = useState('');
  const [bonus, setBonus] = useState('');
  const [released, setReleased] = useState('');
  const [costs, setCosts] = useState('');
  const rate = /^\d{1,4}(,\d{1,4})?$/.test(percent || '0') ? Number(percent.replace(',', '.')) : -1;
  const freed = moneyInput(released || '0');
  const amount = moneyInput(base || '0');
  const result = amount !== null && amount <= sheet.gross && (!rate || amount > 0) && freed !== null && freed <= sheet.discounts
    ? salaryScenario(sheet.net, amount, rate, moneyInput(bonus || '0') ?? -1, freed, moneyInput(costs || '0') ?? -1) : null;
  return <>
    <p>Parta do líquido de {brl(sheet.net)}. Informe apenas diferenças em relação a essa folha. Use a parcela que recebe reajuste, sem incluir verbas eventuais.</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <Amount label="Base do reajuste (R$)" value={base} change={setBase} />
      <Amount label="Reajuste ou promoção (%)" value={percent} change={setPercent} />
      <Amount label="Extras brutos, AC4, férias ou 13º (R$)" value={bonus} change={setBonus} />
      <Amount label="Descontos que terminam (R$)" value={released} change={setReleased} />
      <Amount label="Novos descontos, IR e previdência (R$)" value={costs} change={setCosts} />
    </div>
    {!result ? <p>Revise a base, os valores e o percentual. Use vírgula para decimais.</p> :
      <p className="rounded-xl bg-quantum-accentDim p-3">Aumento bruto {brl(result.raise)} · Variação {signed(result.delta)} · <strong>Líquido do cenário {brl(result.net)}</strong></p>}
    <p>Simulação de uma folha. Campos vazios valem zero. Informe os descontos adicionais, inclusive os de férias e 13º. Não calculamos automaticamente alíquotas militares.</p>
    {result && result.raise > 0 && <MonthlyImpact year={Number(sheet.reference.slice(0, 4))} raise={result.raise} gross={sheet.gross} />}
  </>;
}

function Loans({ sheet, loans }: { sheet: RhnetPreview; loans: ReturnType<typeof installmentPlan> }) {
  const [manual, setManual] = useState('');
  const [remaining, setRemaining] = useState('');
  const amount = moneyInput(manual);
  const eligible = loans.filter(l => !l.ambiguous);
  const valid = amount !== null && amount > 0 && /^\d{1,3}$/.test(remaining) && Number(remaining) <= 599 &&
    eligible.reduce((n, l) => n + l.installmentCents, amount) <= sheet.discounts;
  const plans = eligible.map(l => ({ amount: l.installmentCents as number, remaining: l.remaining }));
  if (valid) plans.push({ amount, remaining: Number(remaining) });
  return <>
    <p>Estimativa para parcelas fixas. Confira o contrato e o último desconto. Nenhuma dívida será alterada.</p>
    {loans.map(l => <p key={l.code}>{l.description} · {l.ambiguous ? 'Código repetido, fora da projeção' :
      l.paid + ' de ' + l.total + ' · ' + brl(l.installmentCents) + ' · última em ' + monthLabel(l.end)}</p>)}
    {!loans.length && <p>Sem contagem de parcelas. Use o PDF original ou informe uma parcela abaixo.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <Amount label="Outra parcela já descontada (R$)" value={manual} change={setManual} />
      <Amount label="Parcelas após este mês (0 se última)" value={remaining} change={setRemaining} />
    </div>
    {(manual || remaining) && !valid && <p>Preencha os dois valores. A soma das parcelas não pode superar os descontos.</p>}
    {valid && <p>Última parcela informada em {monthLabel(monthAfter(sheet.reference, Number(remaining)))}.</p>}
    {plans.length > 0 && <><p>Não repita parcelas acima. Projeção mantendo as demais verbas desta folha.</p>
      <ol className="divide-y divide-quantum-border">{Array.from({ length: 12 }, (_, i) => {
        const freed = plans.reduce((n, l) => n + (l.remaining <= i ? l.amount : 0), 0);
        return <li key={i} className="flex flex-wrap justify-between gap-2 py-2 tabular-nums">
          <span>{monthLabel(monthAfter(sheet.reference, i + 1))} · libera {brl(freed)}</span><strong>Líquido {brl(sheet.net + freed)}</strong>
        </li>;
      })}</ol></>}
  </>;
}

export default function PayTools({ sheet, history, flow, comparison }: { sheet: RhnetPreview; history?: ReactNode; flow?: ReactNode; comparison?: ReactNode }) {
  const [active, setActive] = useState<'raise' | 'loans' | null>(null);
  const [visited, setVisited] = useState({ raise: false, loans: false });
  function toggle(tool: 'raise' | 'loans') {
    setVisited(current => current[tool] ? current : { ...current, [tool]: true });
    setActive(current => current === tool ? null : tool);
  }
  const loans = installmentPlan(sheet);
  const eligible = loans.filter(l => !l.ambiguous);
  const first = Math.min(...eligible.map(l => l.remaining));
  const released = eligible.reduce((sum, l) => sum + (l.remaining === first ? l.installmentCents : 0), 0);
  const card = 'min-w-0 rounded-2xl border border-quantum-border bg-quantum-card p-4 sm:p-5';
  const action = 'flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-semibold';
  return <div className="pay-insights space-y-3 text-sm [overflow-wrap:anywhere]">
    <div className="pay-columns grid gap-3">
      {comparison}
      {history && <section aria-label="Previsão e mudanças" className={card + ' space-y-2'}>{history}</section>}
      {flow && <div className={card}>
        {flow}
        {!history && <p className="mt-3 text-xs text-quantum-fgMuted">Nas folhas salvas, compare os pagamentos e veja a previsão da mesma fonte.</p>}
      </div>}
    </div>
    <section aria-label="Parcelas e simulações" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-60">
          {released > 0 ? <>
            <h4 className="font-semibold">Fim de parcelas · a partir de {monthLabel(monthAfter(sheet.reference, first + 1))}</h4>
            <p><strong className="text-lg text-quantum-accent">{signed(released)}</strong> por mês se as parcelas forem fixas. Confira o contrato.</p>
          </> : <h4 className="font-semibold">Sem parcelas com prazo confirmado</h4>}
          {eligible.length < loans.length && <p>Códigos repetidos ficaram fora da projeção.</p>}
        </div>
        <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <button type="button" aria-expanded={active === 'loans'} className={action + ' border border-quantum-border'}
            onClick={() => toggle('loans')}>
            <CalendarDays size={16} aria-hidden="true" />{active === 'loans' ? 'Fechar calendário' : 'Calendário de parcelas'}
          </button>
          <button type="button" aria-expanded={active === 'raise'} className={action + ' bg-[#103f33] text-white'}
            onClick={() => toggle('raise')}>
            <Calculator size={16} aria-hidden="true" />{active === 'raise' ? 'Fechar simulação' : 'Simular reajuste e extras'}
          </button>
        </div>
      </div>
      {visited.raise && <div hidden={active !== 'raise'} className="mt-4 space-y-3 border-t border-quantum-border pt-4"><Raise sheet={sheet} /></div>}
      {visited.loans && <div hidden={active !== 'loans'} className="mt-4 space-y-3 border-t border-quantum-border pt-4"><Loans sheet={sheet} loans={loans} /></div>}
    </section>
  </div>;
}
