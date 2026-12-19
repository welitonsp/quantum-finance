import { useMemo, useState } from 'react';
import type { AllTransactionsState } from '../../hooks/useAllTransactions';
import { formatBRL } from '../../shared/types/money';
import { familyReview } from './tax/familyReview';

interface Props {
  history: AllTransactionsState;
  uid: string;
  year: number;
  dependents: number;
  payrollHealth: number;
}

const person = (index: number) => index ? 'Dependente ' + index : 'Titular';

export default function FamilyReview({ history, uid, year, dependents, payrollHealth }: Props) {
  const [limit, setLimit] = useState(10);
  const [review, setReview] = useState(new Map<string, string>());
  const rows = useMemo(() => familyReview(history.transactions, uid, year), [history.transactions, uid, year]);
  const people = Array.from({ length: dependents + 1 }, (_, i) => person(i));
  const reviewed = rows.filter(row => review.get(row.id)).length;
  const grouped = people.map(name => {
    const selected = rows.filter(row => review.get(row.id) === name && !row.reversal && !row.duplicate && row.amount !== null);
    const total = (kind: string) => selected.reduce((sum, row) => row.kind === kind ? sum + (row.amount ?? 0) : sum, 0);
    return { name, health: total("health"), education: total("education") };
  }).filter(group => group.health || group.education);
  return (
    <details className="rounded-xl border border-quantum-border px-4 text-sm text-quantum-fg">
      <summary className="cursor-pointer py-4 font-medium">Conferir saúde e educação da família · {year}</summary>
      <div className="space-y-3 pb-4">
        <p>Triagem por descrição e categoria. Confira a data do pagamento, o beneficiário, o comprovante e os reembolsos. As marcações duram nesta tela e não alteram o ajuste.</p>
        {payrollHealth > 0 && <p className="rounded-lg bg-quantum-cardHover p-3">
          Saúde na ficha anual de Remuneração · {formatBRL(payrollHealth)}. Confira o informe por pessoa antes de repetir IPASGO ou coparticipações nas despesas médicas.
        </p>}
        {history.loading ? <p role="status">Consultando movimentações…</p> : history.error ?
          <button type="button" className="min-h-11 text-quantum-accent" onClick={history.reload}>Histórico indisponível. Tentar novamente</button>
          : rows.length === 0 ? <p>Nenhuma movimentação identificada pelos filtros. Confira também os informes e recibos.</p>
          : <>
            <p role="status">{reviewed} de {rows.length} marcações feitas. Alterar o número de dependentes reinicia a conferência.</p>
            {grouped.length > 0 && <div className="space-y-1 rounded-lg bg-quantum-cardHover p-3">
              <p>Pagamentos brutos por pessoa, antes de limites e reembolsos. Exclui folha, possíveis duplicatas, estornos e itens sem categoria ou valor definido. Não use como total dedutível.</p>
              {grouped.map(group => <p key={group.name}>{group.name} · Saúde {formatBRL(group.health)} · Educação {formatBRL(group.education)}</p>)}
            </div>}
            <ul className="divide-y divide-quantum-border">
              {rows.slice(0, limit).map(row => (
                <li key={row.id} className="space-y-1 py-3">
                  <div className="flex flex-wrap justify-between gap-2 font-medium">
                    <span className="min-w-0 break-words">{row.label}</span>
                    <span>{row.amount === null ? 'Valor a conferir' : formatBRL(row.amount)}</span>
                  </div>
                  <p className="text-xs text-quantum-fgMuted">
                    {row.date.split('-').reverse().join('/')} · {row.kind === 'education' ? 'Educação' : row.kind === 'health' ? 'Saúde' : 'Categoria ambígua'} · {row.evidence ? 'Anexo registrado' : 'Sem anexo no lançamento'}
                  </p>
                  {row.reversal && <p>Possível reembolso ou estorno. Localize a despesa original.</p>}
                  {row.duplicate && <p>Possível duplicidade de data, descrição e valor. Confira os dois registros.</p>}
                  <select aria-label={'Conferência de ' + row.label + ' em ' + row.date}
                    className="min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2"
                    value={review.get(row.id) ?? ''} onChange={e => {
                      const value = e.target.value;
                      setReview(previous => new Map(previous).set(row.id, value));
                    }}>
                    <option value="">A conferir</option>
                    {people.map(name => <option key={name}>{name}</option>)}
                    <option>Já consta na folha ou no ajuste</option>
                    <option>Duplicado</option>
                    <option>Reembolso ou estorno</option>
                    <option>Não se aplica</option>
                  </select>
                </li>
              ))}
            </ul>
            {limit < rows.length && <button type="button" className="min-h-11 text-quantum-accent" onClick={() => setLimit(n => n + 10)}>Ver mais lançamentos</button>}
          </>}
        <a className="underline" target="_blank" rel="noopener noreferrer" href="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/pagamentos-ou-doacoes/despesas-dedutiveis">Conferir despesas dedutíveis na Receita Federal</a>
      </div>
    </details>
  );
}
