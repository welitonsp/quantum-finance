import { useId, useMemo, useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { planTaxes } from './tax/taxPlanning';
import type { AnnualInput, AnnualResult } from './tax/taxEngine';
import { useBrasiliaYear } from './useBrasiliaYear';

export default function TaxNextSteps({ year, hasRules, result, pending, missingCount = 0, detailsId, expensePending = 0, expenseReviewId, input, asOf }: {
  year: number;
  hasRules: boolean;
  result: AnnualResult | null;
  pending: boolean;
  missingCount?: number;
  detailsId?: string;
  expensePending?: number;
  expenseReviewId?: string;
  input?: AnnualInput;
  asOf?: Date;
}) {
  const id = useId();
  const currentYear = useBrasiliaYear(asOf);
  const [confirmed, setConfirmed] = useState<AnnualResult | null>(null);
  const eligible = hasRules && year <= currentYear && !pending && expensePending === 0 && result?.status === 'complete' && Boolean(result.best);
  const ready = eligible && confirmed === result;
  const difference = ready && result?.complete && result.simplified
    ? result.simplified.assessedTaxCents - result.complete.assessedTaxCents : 0;
  const due = ready ? result?.projectedTaxDueCents ?? 0 : 0;

  const pgbl = useMemo(() => ready && year === currentYear && input
    ? planTaxes({ base: input }).find(rec => rec.id === 'pgbl' && rec.status === 'ELIGIBLE' && rec.savingsCents > 0)
    : undefined, [ready, year, currentYear, input]);

  return (
    <aside aria-labelledby={id} className="space-y-2 rounded-lg border border-quantum-accent/40 p-3 text-sm">
      <h3 id={id} className="font-semibold">Seu próximo passo no Imposto de Renda</h3>
      {!hasRules || year > currentYear ? (
        <p>Confira a tabela oficial do ano antes de simular. Ainda não há estimativa utilizável para este ano.</p>
      ) : !ready ? (
        <p>Confira os meses da ficha, os informes de todas as fontes e os comprovantes de deduções e reembolsos.
          {pending ? ' Há dados pendentes. Se a ficha estiver parcial, use a projeção confirmada abaixo.' : ' Faça isso antes de usar o saldo para decidir.'}
        </p>
      ) : (
        <>
          {due > 0 && <p>{year === currentYear ? 'Considere reservar' : 'Confira no programa da Receita o saldo estimado de'}{' '}
            <strong>{formatBRL(due)}</strong> para o ajuste anual. O saldo usa os valores conferidos e pode mudar.</p>}
          {difference !== 0 && <p>Compare os comprovantes antes de escolher o modelo {difference > 0 ? 'completo' : 'simplificado'}.
            A diferença estimada é de <strong>{formatBRL(Math.abs(difference))}</strong>.</p>}
          {pgbl && <p>
            Se você já planeja aportar em PGBL, compare taxas e liquidez antes de decidir.
            { ' ' }Neste cenário, {formatBRL(pgbl.outlayCents)} de aporte reduziria o imposto do ajuste em {formatBRL(pgbl.savingsCents)}.
            { ' ' }O imposto é diferido para o resgate. O ano-calendário encerra em 31/12 e a instituição pode exigir processamento antes.
            {pgbl.references.map(ref => <a key={ref.url} className="ml-1 underline" href={ref.url}
              target="_blank" rel="noreferrer noopener">{ref.norm}, {ref.provision}</a>)}
          </p>}
          {due === 0 && difference === 0 && !pgbl && <p>Revise a simulação se surgir novo informe, pagamento ou reembolso.</p>}
        </>
      )}
      {missingCount > 0 && <p>{missingCount} pendência(s) de dados fiscais.{' '}
        {detailsId && <a className="underline" href={`#${detailsId}`}>Ver dados a conferir</a>}
      </p>}
      {expensePending > 0 && <p>{expensePending} pagamento(s) ou devolução(ões) a conferir antes de usar o saldo.{' '}
        {expenseReviewId && <a className="underline" href={`#${expenseReviewId}`}>Revisar despesas</a>}
      </p>}
      {eligible && <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={ready} onChange={e => setConfirmed(e.target.checked ? result : null)} />
        Conferi os dados do ano e os comprovantes.
      </label>}
      <p>{ready ? 'Confiança: estimativa baseada nos dados conferidos. ' : 'Completude: conferência pendente. '}
        {year < currentYear ? 'Ano encerrado. Confira antes de entregar ou retificar.' : 'Revise antes de tomar uma decisão financeira.'}
      </p>
      <a className="underline" href="https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas"
        target="_blank" rel="noreferrer noopener">Tabelas oficiais da Receita Federal</a>
    </aside>
  );
}
