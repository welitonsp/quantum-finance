import { useActiveScenario } from '../intelligence/scenario';
import { ArrowLeft, ArrowRight, ArrowUpRight, Info } from 'lucide-react';
import { PlanArt } from './PlanArt';
import './lifePlan.css';
import { useId, useRef, useState, type FormEvent } from 'react';
import type { Asset } from '../../hooks/useAssets';
import type { Transaction } from '../../shared/types/transaction';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos } from '../../shared/types/money';
import { Reminder } from './Prevention';
import { ownership, retirement, taggedFlow } from './lifeCalculations';

const input = 'plan-input';
const action = 'btn-quantum-primary plan-action';
const grid = 'plan-grid';
function field(name: string, label: string, value = '') {
  return <label>{label}
    <span className="plan-money"><span aria-hidden="true">R$</span>
      <input name={name} required pattern="([0-9]{1,9}([,.][0-9]{1,2})?|[0-9]{1,3}([.][0-9]{3}){1,2}(,[0-9]{1,2})?)" inputMode="decimal"
        defaultValue={value ? value + ',00' : ''} placeholder="0,00"
        onFocus={e => e.currentTarget.select()}
        onBlur={e => {
          const el = e.currentTarget;
          if (el.value && el.validity.valid) el.value = (toCentavos(el.value) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }}
        aria-label={label + ' em reais'} title="Valor em reais, por exemplo 1.200,50" className={input} />
    </span>
  </label>;
}
function reader(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = e.currentTarget;
  const data = new FormData(form);
  requestAnimationFrame(() => form.querySelector('[role="status"], [role="alert"]')?.scrollIntoView?.({ block: 'nearest' }));
  return (name: string) => toCentavos(String(data.get(name) ?? '0'));
}

function Impact({ amount, available }: { amount: number; available: number | null }) {
  if (available === null) return <p>Saldo livre ainda não confirmado.</p>;
  return <p>Se esse valor ainda não está no orçamento, {available >= amount
    ? 'sobram ' + formatBRL(available - amount) : 'faltam ' + formatBRL(amount - available)} no saldo livre de hoje.</p>;
}

function AssetCost({ active, vehicle, available }: { active: boolean; vehicle: boolean; available: number | null }) {
  const [result, setResult] = useState<ReturnType<typeof ownership>>();
  useActiveScenario(active, vehicle ? 'Veículo' : 'Imóvel', result?.cash);
  return <form className="plan-form" onChange={() => setResult(undefined)} onSubmit={e => {
    const read = reader(e);
    setResult(ownership(read('payment'), read('running'), read('tax'), read('insurance'),
      read('maintenance'), read('interest'), read('loss'), Number(new FormData(e.currentTarget).get('km'))));
  }}>
    <div className={grid}>
      {field('payment', 'Parcela mensal', '0')}
      {field('interest', 'Juros dentro da parcela', '0')}
      {field('running', vehicle ? 'Combustível e uso por mês' : 'Condomínio e uso por mês')}
      {field('tax', vehicle ? 'IPVA anual' : 'IPTU anual')}
      {field('insurance', 'Seguro anual', '0')}
      {field('maintenance', 'Manutenção anual', '0')}
      {field('loss', 'Desvalorização anual', '0')}
      {vehicle && <label>Quilômetros por mês (opcional)<input name="km" type="number" min="1" max="100000" className={input} /></label>}
    </div>
    <button className={action}>Calcular custo<ArrowRight size={17} /></button>
    {result === null && <p role="alert">Os juros não podem superar a parcela.</p>}
    {result && <div role="status" className="plan-result plan-cost">
      <p>Desembolso mensal com reservas <strong>{formatBRL(result.cash)}</strong></p>
      <p>Custo mensal estimado <strong>{formatBRL(result.cost)}</strong></p>
      <p>O custo inclui juros e desvalorização e exclui a amortização.
        {result.perKm !== null && ' Custo por km de ' + formatBRL(result.perKm) + '.'}</p>
      <Impact amount={result.cash} available={available} />
    </div>}
  </form>;
}

function Retirement({ active, essential, available }: { active: boolean; essential: number | undefined; available: number | null }) {
  const [result, setResult] = useState<ReturnType<typeof retirement>>();
  useActiveScenario(active, 'Aporte para aposentadoria', result?.deposit);
  return <form className="plan-form" onChange={() => setResult(undefined)} onSubmit={e => {
    const read = reader(e);
    const data = new FormData(e.currentTarget);
    setResult(retirement(read('target'), read('pension'), read('saved'), Number(data.get('years')),
      Number(data.get('duration')), Number(data.get('rate'))));
  }}>
    <p>Use valores de hoje. A projeção considera aportes e retiradas no fim de cada mês e não verifica o direito ao benefício.</p>
    <div className={grid}>
      {field('target', 'Renda mensal desejada')}
      {field('pension', 'Benefício mensal líquido', '0')}
      {field('saved', 'Capital já reservado', '0')}
      <label>Anos até se aposentar<input required type="number" name="years" min="1" max="80" className={input} /></label>
      <label>Anos de retirada<input required type="number" name="duration" min="1" max="80" className={input} /></label>
      <label>Retorno real líquido anual (%)
        <input required type="number" name="rate" step="0.01" min="0" max="15" defaultValue="0" className={input} /></label>
    </div>
    {essential !== undefined && <p>Referência de gastos essenciais mensais no histórico · {formatBRL(essential)}</p>}
    <button className={action}>Projetar aposentadoria<ArrowRight size={17} /></button>
    {result && <div role="status" className="plan-result">
      <p>Aporte mensal estimado <strong>{formatBRL(result.deposit)}</strong></p>
      <p>Complemento mensal de {formatBRL(result.gap)} · Capital necessário de {formatBRL(result.capital)}</p>
      <Impact amount={result.deposit} available={available} />
      <p>Compare prazos e taxas. O retorno informado é uma hipótese e a reserva pode acabar se as retiradas durarem mais.</p>
    </div>}
  </form>;
}

function Insurance({ active }: { active: boolean }) {
  const [quote, setQuote] = useState<{ annual: number; deductible: number; cover: number; value: number; end: string; name: string }>();
  useActiveScenario(active, 'Reserva para o seguro', quote && Math.ceil(quote.annual / 12));
  return <form className="plan-form" onChange={() => setQuote(undefined)} onSubmit={e => {
    const read = reader(e);
    const data = new FormData(e.currentTarget);
    setQuote({ annual: read('annual'), deductible: read('deductible'), cover: read('cover'),
      value: read('value'), end: String(data.get('end')), name: String(data.get('name')) });
  }}>
    <div className={grid}>
      <label>Bem segurado<input name="name" required maxLength={80} className={input} /></label>
      <label>Fim da vigência<input type="date" required name="end" className={input} /></label>
      {field('annual', 'Prêmio anual')}
      {field('deductible', 'Franquia')}
      {field('cover', 'Limite da cobertura')}
      {field('value', 'Valor de reposição')}
    </div>
    <button className={action}>Comparar cobertura<ArrowRight size={17} /></button>
    {quote && <div role="status" className="plan-result">
      <p>Reserva mensal de <strong>{formatBRL(Math.ceil(quote.annual / 12))}</strong></p>
      <p>Franquia de {formatBRL(quote.deductible)}</p>
      <p>{quote.cover < quote.value ? 'Limite abaixo da reposição em ' + formatBRL(quote.value - quote.cover) :
        'O limite informado alcança o valor de reposição.'} Confira exclusões e franquia na apólice.</p>
      <Reminder end={quote.end} min="0001-01-01" label={'Revisar seguro de ' + quote.name} />
    </div>}
  </form>;
}

interface Props {
  assets: Asset[];
  transactions: Transaction[];
  complete: boolean;
  essential: number | undefined;
  available: number | null;
  navigate: (page: string) => void;
}

const tools = [
  { title: 'Veículos e imóveis', description: 'Quanto custa manter seu carro ou imóvel?', link: 'Calcular custos' },
  { title: 'Seguros', description: 'Seu seguro cobre o valor de reposição?', link: 'Ver cobertura' },
  { title: 'Aposentadoria', description: 'Quanto poupar por mês para a renda que deseja?', link: 'Projetar renda' },
  { title: 'MEI e benefícios', description: 'Quanto sobrou no MEI e quais benefícios entraram?', link: 'Ver resumo' },
] as const;

export default function LifePlan({ assets, transactions, complete, essential, available, navigate }: Props) {
  const today = todayLocalISO();
  const [period, setPeriod] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState('vehicle');
  const asset = assets.find(a => a.id === selected);
  const [active, setActive] = useState<number | null>(null);
  const home = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const label = useId();
  const flow = active === 3 && complete && period ? taggedFlow(transactions, period, today) : null;
  const current = active === null ? null : tools[active];
  function show(index: number | null) {
    const previous = active;
    setActive(index);
    requestAnimationFrame(() => {
      const target = index === null && previous !== null
        ? home.current?.querySelectorAll('button')[previous] : heading.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView?.({ block: 'nearest' });
    });
  }
  return <section className="life-plan" aria-labelledby={label}>
    <div hidden={active !== null}>
      <h2 id={active === null ? label : undefined}>Planejamento familiar e profissional</h2>
      <p className="plan-sub">Simule custos e planeje sua renda.</p>
      {available !== null && available < 0 && <button className="plan-link" onClick={() => navigate('contas-a-pagar')}>
        Faltam {formatBRL(-available)} no saldo livre. Revisar vencimentos <ArrowUpRight size={16} /></button>}
      <div className="plan-options" ref={home}>
        {tools.map((tool, i) => <button className="plan-option" key={tool.title} data-tone={i}
          type="button" onClick={() => show(i)}>
          <PlanArt index={i} />
          <span className="plan-name">{tool.title}</span>
          <span className="plan-description">{tool.description}</span>
          <span className="plan-go">{tool.link}<ArrowRight size={16} aria-hidden="true" /></span>
        </button>)}
      </div>
    </div>
    <div hidden={active === null} className="plan-work" data-tone={active}>
      <button type="button" className="plan-link" onClick={() => show(null)}><ArrowLeft size={16} /> Todas as opções</button>
      <div className="plan-head">
        <div>
          <h2 tabIndex={-1} ref={heading} id={current ? label : undefined}>{current?.title}</h2>
          <p className="plan-sub">{current?.description}</p>
        </div>
        {active !== null && <PlanArt index={active} />}
      </div>
      <div hidden={active !== 0}>
        <div className="plan-assets">
          <label>Bem para análise<select className={input} value={selected} onChange={e => setSelected(e.target.value)}>
            <option value="vehicle">Simular veículo</option><option value="home">Simular imóvel</option>
            {assets.filter(a => a.kind !== 'outro').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select></label>
          <button className="plan-link" onClick={() => navigate('patrimonio')}>Atualizar patrimônio <ArrowUpRight size={16} /></button>
        </div>
        {asset && <p>Valor em {asset.valuedOn.split('-').reverse().join('/')} · {formatBRL(asset.valueCents)}</p>}
        <AssetCost active={active === 0} key={selected} vehicle={asset ? asset.kind === 'veiculo' : selected === 'vehicle'} available={available} />
      </div>
      <div hidden={active !== 1}><Insurance active={active === 1} /></div>
      <div hidden={active !== 2}><Retirement active={active === 2} essential={essential} available={available} /></div>
      <div hidden={active !== 3}>
        <label className="plan-period">Mês dos lançamentos<input type="month" className={input} value={period} max={today.slice(0, 7)} onChange={e => setPeriod(e.target.value)} /></label>
        {flow ? <div role="status">
          <dl className="plan-metrics">
            {([['Resultado do MEI', flow.income - flow.costs], ['Entradas', flow.income], ['Gastos líquidos', flow.costs], ['Benefícios pessoais', flow.benefits]] as const)
              .map(([name, amount]) => <div key={name}><dt>{name}</dt><dd>{formatBRL(amount)}</dd></div>)}
          </dl>
          {flow.ambiguous > 0 && <p>Revise {flow.ambiguous} lançamento(s) com etiquetas conflitantes ou sem valor.</p>}
          {flow.costs > flow.income && <p>Os gastos superam as entradas. Confira se há recebimentos sem etiqueta.</p>}
        </div> : <p>Selecione o mês e aguarde o histórico completo.</p>}
        <p>Use a etiqueta <b>mei</b> nos lançamentos do negócio e <b>benefício</b> nos recebimentos pessoais. O resumo não apura tributos.</p>
        <button className="plan-link" onClick={() => navigate('history')}>Conferir movimentações <ArrowUpRight size={16} /></button>
      </div>
      {active !== 3 && <p className="plan-note"><Info size={15} />Simulação temporária. Não altera seu saldo.</p>}
    </div>
  </section>;
}
