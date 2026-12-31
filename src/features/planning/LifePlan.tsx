import { useState, type FormEvent } from 'react';
import type { Asset } from '../../hooks/useAssets';
import type { Transaction } from '../../shared/types/transaction';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos } from '../../shared/types/money';
import { Reminder } from './Prevention';
import { ownership, retirement, taggedFlow } from './lifeCalculations';

const input = 'block w-full min-w-0 min-h-11 mt-1 rounded-lg border border-quantum-border bg-quantum-bgSecondary px-3 text-base text-quantum-fg';
const action = 'min-h-11 rounded-lg btn-quantum-primary px-4 font-semibold';
const grid = 'grid gap-3 sm:grid-cols-2';
function field(name: string, label: string, value = '') {
  return <label className="min-w-0">{label} (R$)
    <input name={name} required pattern="[0-9]{1,9}([,.][0-9]{1,2})?" inputMode="decimal" defaultValue={value}
      title="Sem separador de milhares, com até duas casas decimais" className={input} />
  </label>;
}
function reader(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  return (name: string) => toCentavos(String(data.get(name) ?? '0'));
}

function Impact({ amount, available }: { amount: number; available: number | null }) {
  if (available === null) return <p>Saldo livre ainda não confirmado.</p>;
  return <p>Se todo o valor for adicional ao que já está previsto, {available >= amount
    ? 'sobram ' + formatBRL(available - amount) : 'faltam ' + formatBRL(amount - available)} no saldo livre de hoje. Confira parcelas e reservas já incluídas.</p>;
}

function AssetCost({ vehicle, available }: { vehicle: boolean; available: number | null }) {
  const [result, setResult] = useState<ReturnType<typeof ownership>>();
  return <form className="space-y-3" onChange={() => setResult(undefined)} onSubmit={e => {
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
      {field('loss', 'Desvalorização anual estimada', '0')}
      {vehicle && <label>Quilômetros por mês<input name="km" type="number" min="1" max="100000" className={input} /></label>}
    </div>
    <button className={action}>Calcular custo</button>
    {result === null && <p role="alert">Os juros não podem superar a parcela.</p>}
    {result && <div role="status" className="space-y-2">
      <p>Desembolso mensal com reservas <strong>{formatBRL(result.cash)}</strong></p>
      <p>Custo mensal sem amortização, com juros e desvalorização <strong>{formatBRL(result.cost)}</strong>
        {result.perKm !== null && ' · ' + formatBRL(result.perKm) + '/km'}</p>
      <Impact amount={result.cash} available={available} />
    </div>}
  </form>;
}

function Retirement({ essential, available }: { essential: number | undefined; available: number | null }) {
  const [result, setResult] = useState<ReturnType<typeof retirement>>();
  return <form className="space-y-3" onChange={() => setResult(undefined)} onSubmit={e => {
    const read = reader(e);
    const data = new FormData(e.currentTarget);
    setResult(retirement(read('target'), read('pension'), read('saved'), Number(data.get('years')),
      Number(data.get('duration')), Number(data.get('rate'))));
  }}>
    <p>Use reais de hoje e informe a renda prevista pelo seu regime. A simulação não verifica direito ao benefício. Aportes e saques no fim do mês, até consumir a reserva.</p>
    <div className={grid}>
      {field('target', 'Renda mensal desejada')}
      {field('pension', 'Benefício líquido mensal previsto', '0')}
      {field('saved', 'Capital já reservado', '0')}
      <label>Anos até se aposentar<input required type="number" name="years" min="1" max="80" className={input} /></label>
      <label>Anos de retirada<input required type="number" name="duration" min="1" max="80" className={input} /></label>
      <label>Retorno real líquido anual (%)
        <input required type="number" name="rate" step="0.01" min="0" max="15" defaultValue="0" className={input} /></label>
    </div>
    {essential !== undefined && <p>Referência de gastos essenciais mensais no histórico · {formatBRL(essential)}</p>}
    <button className={action}>Projetar aposentadoria</button>
    {result && <div role="status" className="space-y-2">
      <p>Complemento mensal de {formatBRL(result.gap)} · Capital necessário de {formatBRL(result.capital)}</p>
      <p>Aporte mensal estimado <strong>{formatBRL(result.deposit)}</strong></p>
      <Impact amount={result.deposit} available={available} />
      <p>Compare prazos e taxas. O retorno informado é uma hipótese e a reserva pode acabar se as retiradas durarem mais.</p>
    </div>}
  </form>;
}

function Insurance() {
  const [quote, setQuote] = useState<{ annual: number; deductible: number; cover: number; value: number; end: string; name: string }>();
  return <form className="space-y-3" onChange={() => setQuote(undefined)} onSubmit={e => {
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
    <button className={action}>Comparar cobertura</button>
    {quote && <div role="status">
      <p>Reserva mensal de {formatBRL(Math.ceil(quote.annual / 12))} · Franquia de {formatBRL(quote.deductible)}</p>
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

export default function LifePlan({ assets, transactions, complete, essential, available, navigate }: Props) {
  const today = todayLocalISO();
  const [period, setPeriod] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState('vehicle');
  const asset = assets.find(a => a.id === selected);
  const flow = complete && period ? taggedFlow(transactions, period, today) : null;
  return <details className="space-y-4 rounded-xl border border-quantum-border p-4 text-sm text-quantum-fg">
    <summary className="cursor-pointer font-semibold">Planejamento familiar e profissional</summary>
    <p>Simulações temporárias. Os resultados não alteram o saldo nem criam lançamentos.</p>
    {available !== null && available < 0 && <button className="min-h-11 text-quantum-accent" onClick={() => navigate('contas-a-pagar')}>
      Faltam {formatBRL(-available)} no saldo livre. Revisar vencimentos</button>}
    <details className="space-y-3 border-t border-quantum-border">
      <summary className="cursor-pointer py-3 font-medium">Veículos e imóveis</summary>
      <label>Bem para análise<select className={input} value={selected} onChange={e => setSelected(e.target.value)}>
        <option value="vehicle">Simular veículo</option><option value="home">Simular imóvel</option>
        {assets.filter(a => a.kind !== 'outro').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
      {asset && <p>Valor informado em {asset.valuedOn.split('-').reverse().join('/')} · {formatBRL(asset.valueCents)}</p>}
      <AssetCost key={selected} vehicle={asset ? asset.kind === 'veiculo' : selected === 'vehicle'} available={available} />
      <button className="min-h-11 text-quantum-accent" onClick={() => navigate('patrimonio')}>Atualizar patrimônio</button>
    </details>
    <details className="space-y-3 border-t border-quantum-border">
      <summary className="cursor-pointer py-3 font-medium">Seguros e coberturas</summary>
      <Insurance />
    </details>
    <details className="space-y-3 border-t border-quantum-border">
      <summary className="cursor-pointer py-3 font-medium">Aposentadoria e renda futura</summary>
      <Retirement essential={essential} available={available} />
    </details>
    <details className="space-y-3 border-t border-quantum-border">
      <summary className="cursor-pointer py-3 font-medium">MEI e benefícios recebidos</summary>
      <p>Em Movimentações, use a etiqueta <strong>mei</strong> para entradas e gastos do negócio ou <strong>benefício</strong> para recebimentos pessoais. Esta visão não apura tributos.</p>
      <label>Mês dos lançamentos<input type="month" className={input} value={period} max={today.slice(0, 7)} onChange={e => setPeriod(e.target.value)} /></label>
      {flow ? <div role="status">
        <p>MEI · Entradas {formatBRL(flow.income)} · Gastos líquidos {formatBRL(flow.costs)}</p>
        <p>Resultado <strong>{formatBRL(flow.income - flow.costs)}</strong> · Benefícios pessoais {formatBRL(flow.benefits)}</p>
        {flow.ambiguous > 0 && <p>Revise {flow.ambiguous} lançamento(s) excluído(s) por conflito de etiquetas ou valor ausente.</p>}
        {flow.costs > flow.income && <p>Os gastos superam as entradas do negócio. Confira se há recebimentos sem etiqueta.</p>}
      </div> : <p>Selecione o mês e aguarde o histórico completo.</p>}
      <button className="min-h-11 text-quantum-accent" onClick={() => navigate('history')}>Conferir movimentações</button>
    </details>
  </details>;
}
