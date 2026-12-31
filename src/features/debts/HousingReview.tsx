import type { Debt, DebtUpdateDTO } from '../../hooks/useDebts';
import { moduleCard, modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { ContractTiles, day, DebtChoice, plural } from './contractParts';
import { compareHousing, type HousingStatement } from './housingStatement';

/** Financiamento da casa: números do banco e o que mudaria em Dívidas. */
export default function HousingReview({ statement, matches, debtId, onSelect, busy, done, outdated, onUpdate }: {
  statement: HousingStatement; matches: readonly Debt[]; debtId: string; onSelect: (id: string) => void;
  busy: boolean; done: string; outdated: boolean; onUpdate: (id: string, data: DebtUpdateDTO) => void;
}) {
  const { next, overdue, paidInYear } = statement;
  const debt = matches.find(d => d.id === debtId);
  return <>
    <ContractTiles items={[
      [`Saldo devedor em ${day(statement.balanceOn)}`, formatBRL(statement.balanceCents)],
      ['Pagas', `${statement.paid} de ${statement.installments}`],
      ['Faltam', plural(statement.installments - statement.paid)],
      [`Próxima, em ${day(next.dueOn)}`, formatBRL(next.totalCents)],
      ['Seguro dentro da próxima', formatBRL(next.insuranceCents)],
      [`Pago em ${paidInYear.year} (${plural(paidInYear.count)})`, formatBRL(paidInYear.totalCents)],
    ]} />
    {overdue.count > 0 && <p role="alert">O banco mostra {plural(overdue.count)} em atraso, no total de {formatBRL(overdue.totalCents)}.</p>}
    {done ? <p role="status">{done}</p>
      : outdated ? <p role="alert">Este demonstrativo é de {day(statement.asOf)}. Baixe um atual no banco para comparar com Dívidas.</p>
        : !matches.length ? <p>Nenhum financiamento em Dívidas tem {statement.installments} parcelas. Cadastre em Adicionar Dívida, com a parcela que diminui todo mês (SAC), e leia o documento de novo.</p>
          : <div className="space-y-3">
            <DebtChoice matches={matches} debtId={debtId} onSelect={onSelect} />
            {debt && <Comparison statement={statement} debt={debt} busy={busy} onUpdate={onUpdate} />}
          </div>}
  </>;
}

function Comparison({ statement, debt, busy, onUpdate }: {
  statement: HousingStatement; debt: Debt; busy: boolean; onUpdate: (id: string, data: DebtUpdateDTO) => void;
}) {
  const { appLeft, bankLeft, differenceCents, update, upToDate } = compareHousing(statement, debt);
  return <section aria-label="Comparação com Dívidas" className={`${moduleCard} space-y-3 p-4`}>
    <h3 className="break-words font-semibold">{debt.name}</h3>
    <dl className="grid gap-3 sm:grid-cols-2">
      <div><dt className="text-xs text-quantum-fgMuted">Saldo em Dívidas</dt><dd className="font-semibold tabular-nums">{formatBRL(debt.remainingCents)}</dd></div>
      <div><dt className="text-xs text-quantum-fgMuted">Faltam no app</dt><dd className="font-semibold">{plural(appLeft)}</dd></div>
    </dl>
    {appLeft !== bankLeft && <p><strong>O app conta {plural(Math.abs(appLeft - bankLeft))} a {appLeft > bankLeft ? 'mais' : 'menos'} que o banco.</strong></p>}
    {upToDate
      ? <p role="status">Contagem e parcela iguais às do banco.{differenceCents !== 0 && ` O saldo difere em ${formatBRL(Math.abs(differenceCents) as Centavos)}, dentro da correção de um mês, então não precisa mudar.`}</p>
      : <>
        <p>O saldo passa para {formatBRL(statement.balanceCents)}, com {plural(bankLeft)} por pagar.</p>
        <button type="button" disabled={busy} onClick={() => onUpdate(debt.id, update)} className={modulePrimaryButton}>Atualizar com os números do banco</button>
      </>}
  </section>;
}
