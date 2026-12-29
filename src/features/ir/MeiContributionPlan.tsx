import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';

// Lei 8.212/1991, art. 21, § 2º, II, a. Referências em centavos por competência.
// O planejamento não fornece valores ao ajuste anual nem ao cadastro do dependente.
const rates = [
  { year: 2026, cents: 8_105, source: 'https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal' },
  { year: 2027, cents: 8_715, source: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d13219.htm' },
] as const;
const months = rates.flatMap(rate => Array.from({ length: 12 }, (_, i) => ({
  ...rate, label: String(i + 1).padStart(2, '0') + '/' + rate.year,
})));

export default function MeiContributionPlan({ year }: { year: 2026 | 2027 }) {
  const [income, setIncome] = useState('');
  const first = months.findIndex(m => m.year === year);
  const [start, setStart] = useState(first);
  const [end, setEnd] = useState(first + 11);
  const period = months.slice(start, end + 1);
  const total = period.reduce((sum, month) => sum + month.cents, 0);
  const select = 'mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2 text-quantum-fg';

  return (
    <details className="group/mei rounded-xl border border-quantum-border px-3 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium text-quantum-accent">
        Meu dependente é MEI
      </summary>
      <div className="hidden space-y-3 pb-3 text-quantum-fgMuted group-open/mei:block">
        <p>Se você paga a guia do MEI de outra pessoa, o INSS continua sendo dela. Se já a incluiu como dependente, conte essa pessoa só uma vez.</p>
        <label className="block font-medium text-quantum-fg">
          Em {year}, essa pessoa teve renda tributável declarada com você?
          <select className={select} value={income} onChange={e => setIncome(e.target.value)}>
            <option value="">Ainda não sei</option>
            <option value="no">Não</option>
            <option value="yes">Sim</option>
          </select>
        </label>
        <div aria-live="polite" className="rounded-lg bg-quantum-card p-3">
          {income === 'no' ? (
            <p><strong className="text-quantum-fg">Não desconte o INSS dela no seu imposto.</strong> Ela pode continuar como dependente se cumprir as condições da Receita.</p>
          ) : income === 'yes' ? (
            <p>Confira os rendimentos dela e os comprovantes de pagamento. Verifique a parte do INSS separadamente. Não use o valor total da guia como dedução.</p>
          ) : (
            <p>Mesmo sem lucro no MEI, confira se houve salário, aluguel ou pagamento pelo trabalho na empresa. Não use o faturamento da empresa como renda pessoal.</p>
          )}
        </div>
        <h4 className="pt-1 font-semibold text-quantum-fg">Quanto vai para o INSS?</h4>
        <p>Escolha os meses indicados nas guias do MEI (DAS). A previsão não altera seu Imposto de Renda.</p>
        <div className="grid grid-cols-2 gap-3">
          <label>Primeiro mês
            <select aria-label="Primeiro mês do MEI" className={select} value={start} onChange={e => {
              const next = Number(e.target.value);
              setStart(next);
              setEnd(Math.max(next, end));
            }}>
              {months.map((m, i) => <option key={m.label} value={i}>{m.label}</option>)}
            </select>
          </label>
          <label>Último mês
            <select aria-label="Último mês do MEI" className={select} value={end} onChange={e => setEnd(Number(e.target.value))}>
              {months.map((m, i) => <option key={m.label} value={i} disabled={i < start}>{m.label}</option>)}
            </select>
          </label>
        </div>
        <div aria-live="polite" aria-atomic="true" className="space-y-1 tabular-nums">
          {rates.map(rate => {
            const count = period.filter(m => m.year === rate.year).length;
            return count > 0 && (
              <div key={rate.year} className="flex flex-wrap justify-between gap-x-2">
                <span>{rate.year} · {count} × {formatBRL(rate.cents)}</span>
                <span>{formatBRL(count * rate.cents)}</span>
              </div>
            );
          })}
          <p className="flex flex-wrap justify-between gap-x-2 font-semibold text-quantum-fg">
            <span>INSS previsto</span><span>{formatBRL(total)}</span>
          </p>
        </div>
        <p>O INSS do MEI comum corresponde a 5% do salário mínimo. A guia pode incluir outros impostos e juros. Esta previsão não vale para MEI caminhoneiro.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-quantum-accent underline">
          <a href="https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/perguntas-e-respostas/dirpf/p-r-irpf-2026-v1-00-2026-04-23.pdf/#page=174" target="_blank" rel="noopener noreferrer">
            Receita Federal · pergunta 338
          </a>
          {rates.map(rate => <a key={rate.year} href={rate.source} target="_blank" rel="noopener noreferrer">
            {rate.year === 2026 ? 'Tabela do INSS 2026' : 'Decreto 13.219/2026'}
          </a>)}
        </div>
      </div>
    </details>
  );
}
