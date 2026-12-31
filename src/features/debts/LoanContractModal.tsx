import { useEffect, useRef, useState } from 'react';
import type { Debt, DebtCreateDTO, DebtUpdateDTO } from '../../hooks/useDebts';
import { moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { formatPercent } from '../../utils/formatters';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { ContractTiles, day, DebtChoice, plural } from './contractParts';
import HousingReview from './HousingReview';
import { debtsForHousing, isHousingStatement, parseHousingStatement, type HousingStatement } from './housingStatement';
import {
  compareContract, debtFromContract, debtsForContract, LoanContractError, openTotalCents, parseLoanContract,
  type LoanContract,
} from './loanContract';

/** Documento mais velho que isso já perdeu parcelas: comparar levaria a dívida para trás. */
const MAX_AGE_DAYS = 45;

const ageInDays = (iso: string) => Math.round((Date.parse(todayLocalISO()) - Date.parse(iso)) / 86_400_000);

/**
 * Lê a «Planilha de Evolução do Contrato» ou o demonstrativo do financiamento da casa no aparelho, separa o saldo de hoje do total
 * com juros e aponta diferenças com a dívida cadastrada. Só grava com um toque; o PDF não é guardado.
 */
export default function LoanContractModal({ debts, onClose, onUpdate, onCreate }: {
  debts: readonly Debt[];
  onClose: () => void;
  onUpdate: (id: string, data: DebtUpdateDTO) => Promise<void>;
  onCreate: (data: DebtCreateDTO) => Promise<void>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);
  const [contract, setContract] = useState<LoanContract | null>(null);
  const [housing, setHousing] = useState<HousingStatement | null>(null);
  const [debtId, setDebtId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function read(file: File | undefined) {
    if (!file || busy) return;
    setContract(null); setHousing(null); setError(''); setDone(''); setBusy(true);
    try {
      const { readRhnetCells } = await import('../remuneracao/readRhnetPayslip');
      const pages = await readRhnetCells(file);
      const only = (matches: Debt[]) => setDebtId(matches.length === 1 ? matches[0]!.id : '');
      if (isHousingStatement(pages)) {
        const parsed = parseHousingStatement(pages);
        only(debtsForHousing(parsed, debts));
        setHousing(parsed);
        return;
      }
      const parsed = parseLoanContract(pages);
      only(debtsForContract(parsed, debts));
      setContract(parsed);
    } catch (e) {
      setError(e instanceof LoanContractError ? e.message
        : 'Não consegui abrir este PDF. Use o arquivo original do banco, de até 2 MB e sem senha.');
    } finally {
      setBusy(false);
    }
  }

  async function save(action: () => Promise<void>, message: string) {
    setBusy(true); setError('');
    try {
      await action();
      setDone(message);
    } catch (e) {
      logSanitizedFirebaseError('debt_update', e);
      setError('Não foi possível gravar. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Ler contrato do banco"
      className="fixed inset-0 z-[100] !m-0 flex items-center justify-center bg-quantum-bg/80 p-3 backdrop-blur-sm outline-none sm:p-6">
      <div className="max-h-[92vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-xl border border-quantum-border bg-quantum-card p-4 text-sm text-quantum-fg sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold">Ler contrato do banco</h2>
          <button type="button" onClick={onClose} className={moduleSecondaryButton}>Fechar</button>
        </div>
        <label className="block">PDF da Caixa: «Planilha de Evolução do Contrato» ou «Demonstrativo de Evolução - Habitação»
          <input className="mt-1 block min-h-11 w-full text-sm" type="file" accept="application/pdf,.pdf" disabled={busy}
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; void read(file); }} />
        </label>
        <p className="text-xs text-quantum-fgMuted">A leitura acontece no aparelho e o PDF não é guardado.</p>
        {busy && <p role="status">{contract || housing ? 'Gravando…' : 'Lendo o contrato…'}</p>}
        {error && <p role="alert">{error}</p>}
        {housing && <HousingReview statement={housing} matches={debtsForHousing(housing, debts)} debtId={debtId} onSelect={setDebtId} busy={busy}
          done={done} outdated={ageInDays(housing.asOf) > MAX_AGE_DAYS}
          onUpdate={(id, data) => void save(() => onUpdate(id, data), 'Financiamento atualizado com os números do banco.')} />}
        {contract && <>
          <ContractNumbers contract={contract} />
          {done ? <p role="status">{done}</p>
            : ageInDays(contract.asOf) > MAX_AGE_DAYS
              ? <p role="alert">Esta planilha é de {day(contract.asOf)}. Baixe uma atual no banco para comparar com Dívidas.</p>
              : <Comparison contract={contract} debts={debts} debtId={debtId} onSelect={setDebtId} busy={busy}
                onUpdate={(id, data) => void save(() => onUpdate(id, data), 'Dívida atualizada com os números do banco.')}
                onCreate={data => void save(() => onCreate(data), 'Empréstimo cadastrado em Dívidas.')} />}
        </>}
      </div>
    </div>
  );
}

function ContractNumbers({ contract }: { contract: LoanContract }) {
  const total = openTotalCents(contract);
  const last = contract.open[contract.open.length - 1];
  const items: [string, string][] = [
    [`Saldo devedor em ${day(contract.asOf)}`, formatBRL(contract.balanceCents)],
    ['Se pagar até o fim', formatBRL(total)],
    ['Juros que ainda vão correr', formatBRL(Math.max(0, total - contract.balanceCents) as Centavos)],
    ['Parcela', `${formatBRL(contract.installmentCents)}, juros de ${formatPercent(contract.monthlyRate * 100, 2)} ao mês`],
    ['Em aberto no banco', plural(contract.open.length)],
    ['Última parcela', last ? day(last.dueOn) : 'Contrato quitado'],
  ];
  return <ContractTiles items={items} />;
}

function Comparison({ contract, debts, debtId, onSelect, busy, onUpdate, onCreate }: {
  contract: LoanContract; debts: readonly Debt[]; debtId: string; busy: boolean;
  onSelect: (id: string) => void; onUpdate: (id: string, data: DebtUpdateDTO) => void; onCreate: (data: DebtCreateDTO) => void;
}) {
  const matches = debtsForContract(contract, debts);
  const debt = matches.find(d => d.id === debtId);
  const created = debtFromContract(contract, `Empréstimo Caixa de ${day(contract.contractedOn).slice(3)}`);

  if (!contract.open.length) return <p>Este contrato não tem mais parcelas em aberto.</p>;
  if (!matches.length) {
    return created
      ? <div className="space-y-3">
        <p>Nenhuma dívida cadastrada tem parcela de {formatBRL(contract.installmentCents)}.</p>
        <button type="button" disabled={busy} onClick={() => onCreate(created)} className={modulePrimaryButton}>Cadastrar em Dívidas</button>
      </div>
      : <p>Este empréstimo é descontado em folha e ainda não está em Dívidas. Importe primeiro o contracheque mais recente em Remuneração: ele cadastra o empréstimo com a contagem da folha. Depois, leia este contrato de novo.</p>;
  }
  return <div className="space-y-3">
    <DebtChoice matches={matches} debtId={debtId} onSelect={onSelect} />
    {debt && <DebtComparison contract={contract} debt={debt} busy={busy} onUpdate={onUpdate} />}
  </div>;
}

function DebtComparison({ contract, debt, busy, onUpdate }: {
  contract: LoanContract; debt: Debt; busy: boolean; onUpdate: (id: string, data: DebtUpdateDTO) => void;
}) {
  const { appLeft, withheld, extraInPayroll, update, upToDate } = compareContract(contract, debt);
  const payroll = isPayrollLoanDebt(debt);
  const extra = Math.abs(extraInPayroll);
  return <section aria-label="Comparação com Dívidas" className={`${moduleCard} space-y-3 p-4`}>
    <h3 className="break-words font-semibold">{debt.name}</h3>
    <dl className="grid gap-3 sm:grid-cols-2">
      <div><dt className="text-xs text-quantum-fgMuted">Faltam no banco</dt><dd className="font-semibold">{plural(contract.open.length)}</dd></div>
      <div><dt className="text-xs text-quantum-fgMuted">{payroll ? 'Faltam na folha' : 'Faltam no app'}</dt><dd className="font-semibold">{plural(appLeft)}</dd></div>
    </dl>
    <ul className="list-disc space-y-1 pl-5">
      {withheld.length > 0 && <li>
        Pela data, seu salário já pagou {withheld.length === 1 ? 'a parcela' : 'as parcelas'} de {withheld.map(row => day(row.dueOn)).join(', ')}. O banco ainda não deu baixa.
      </li>}
      {payroll && extraInPayroll === 0 && <li>Descontado isso, a folha e o banco têm a mesma contagem.</li>}
      {extraInPayroll > 0 && <li><strong>A folha prevê {plural(extra)} a mais que o banco.</strong> No fim do contrato, confira se o desconto parou na hora certa.</li>}
      {extraInPayroll < 0 && <li><strong>A folha termina {plural(extra)} antes do banco.</strong> Pergunte ao banco como {extra === 1 ? 'essa parcela será paga' : 'essas parcelas serão pagas'}.</li>}
      {contract.postponed.length > 0 && <li>
        O banco prorrogou {contract.postponed.length === 1 ? 'a parcela' : 'as parcelas'} de {contract.postponed.map(day).join(', ')} para o fim do contrato{extraInPayroll !== 0 ? ', o que pode explicar a diferença' : ''}.
      </li>}
      {update?.remainingCents !== undefined && !upToDate && <li>
        O saldo em Dívidas passa de {formatBRL(debt.remainingCents)} para {formatBRL(update.remainingCents)}, sem os juros que ainda vão correr.
      </li>}
    </ul>
    {!update && <p role="alert">A contagem do app não cabe no contrato, então nada será alterado. {payroll ? 'Atualize primeiro as parcelas pelo contracheque mais recente.' : 'Confira se é a dívida certa.'}</p>}
    {upToDate && <p role="status">Dívidas já está com os números deste contrato.</p>}
    {update && !upToDate && <button type="button" disabled={busy} onClick={() => onUpdate(debt.id, update)} className={modulePrimaryButton}>Atualizar com os números do banco</button>}
  </section>;
}
