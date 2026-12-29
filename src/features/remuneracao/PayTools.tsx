import { useState, type ReactNode } from 'react';
import { formatBRL as brl } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import { monthLabel } from './payrollDisplay';
import { inspectPay, installmentPlan, moneyInput, monthAfter, salaryScenario } from './payInsights';

const field = 'mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-3 text-base tabular-nums text-quantum-fg';
const signed = (v: number) => (v > 0 ? '+' : '') + brl(v);

export function PayTool({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="min-w-0 border-t border-quantum-border px-4 text-sm [overflow-wrap:anywhere]"
    onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-quantum-accent">{title}</summary>
    {open && <div className="space-y-3 pb-4">{children}</div>}
  </details>;
}

export function Amount({ label, value, change }: { label: string; value: string; change: (v: string) => void }) {
  return <label className="block min-w-0">{label}
    <input className={field} inputMode="decimal" placeholder="0,00" value={value} onChange={e => change(e.currentTarget.value)} />
  </label>;
}

export function HistoryInsights({ current, prior }: { current: RhnetPreview; prior: RhnetPreview[] }) {
  const [months, setMonths] = useState(6);
  const [extras, setExtras] = useState('');
  const { count, alerts, sample, next, error } = inspectPay(current, prior, months);
  const extra = moneyInput(extras || '0');
  return <>
    <label className="block max-w-64">Histórico da mesma fonte
      <select className={field} value={months} onChange={e => setMonths(Number(e.target.value))}>
        {[3, 6, 12].map(n => <option key={n} value={n}>Últimos {n} meses</option>)}
      </select>
    </label>
    <p>{count} de {months} folhas anteriores disponíveis. Meses ausentes ficam fora da análise.</p>
    {count < 3 ? <p>Para conferir mudanças, salve pelo menos três folhas anteriores.</p> :
      alerts.length ? <><p>Confira o impacto no líquido em relação à mediana. Uma diferença pode ser legítima.</p>
        <ul className="divide-y divide-quantum-border">{alerts.map((a, index) => <li key={a.label + index} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{a.label} · {a.message}</span><strong>{signed(a.delta)}</strong>
        </li>)}</ul></> : <p>Nenhuma mudança acima dos critérios de revisão.</p>}
    <h4 className="font-semibold">Estimativa para {monthLabel(monthAfter(current.reference, 1))}</h4>
    {!next ? <p>Sem base recorrente suficiente. São necessárias três folhas, incluindo a atual.</p> : <>
      <p>Base de {sample} folhas, incluindo a atual · {sample < 6 ? 'histórico curto' : sample < months ? 'histórico com lacunas' : 'período completo'}. Bruto recorrente {brl(next.gross)} menos descontos habituais de {brl(next.discounts)}.</p>
      <div className="max-w-80"><Amount label="Extras líquidos confirmados (R$)" value={extras} change={setExtras} /></div>
      {extra === null ? <p>Confira o valor em reais.</p> : <p className="text-xl font-semibold text-quantum-accent">{brl(next.net + extra)}</p>}
      <details><summary className="cursor-pointer py-2">Ver rubricas da estimativa</summary>
        {next.regular.map(l => <p key={l.id}>{l.item.description} · {l.item.nature} · {brl(l.typical)}</p>)}
      </details>
      <p>Projeção histórica, sem recalcular impostos ou prever o fim de parcelas. Confira descontos ligados a extras.</p>
    </>}
    {error !== null && <p>Teste com o mês atual · o líquido observado ficou {signed(error)} em relação à estimativa feita só com os meses anteriores.</p>}
    <details><summary className="cursor-pointer py-2">Como identificamos mudanças</summary>
      <p>Usamos a mediana de cada rubrica presente em pelo menos dois terços das folhas. Excluímos 13º e proventos identificados como extras. A mudança deve alcançar o maior entre R$ 10, 10% e três desvios absolutos medianos. Também indicamos descontos novos e rubricas recorrentes ausentes.</p>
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
  </>;
}

function Loans({ sheet }: { sheet: RhnetPreview }) {
  const loans = installmentPlan(sheet);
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

export default function PayTools({ sheet, history }: { sheet: RhnetPreview; history?: ReactNode }) {
  return <div className="min-w-0 rounded-2xl border border-quantum-border bg-quantum-card">
    <PayTool title="Conferir mudanças e prever o próximo pagamento">
      {history ?? <p>Para comparar com a mesma fonte, abra esta competência nas folhas salvas.</p>}
    </PayTool>
    <PayTool title="Simular reajuste e extras"><Raise sheet={sheet} /></PayTool>
    <PayTool title="Quando terminam as parcelas?"><Loans sheet={sheet} /></PayTool>
  </div>;
}
