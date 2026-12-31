import { useMemo, useRef, useState } from 'react';
import { CalendarCheck, EyeOff } from 'lucide-react';
import {
  ModuleColumn, ModuleColumns, ModuleEmpty, ModuleLoading, moduleCard, moduleSecondaryButton,
} from '../../shared/components/ui/ModuleLayout';
import { formatBRL } from '../../shared/types/money';
import { readHidden, writeHidden } from '../recurring/hiddenBills';
import { shortDate, type Bill } from './bills';
import { DebtBar, debtBasis, DebtLegend, GROUP_LABEL, monthName } from './DebtBreakdown';
import { DEBT_GROUPS, type MonthDebtItem } from './monthlyDebt';
import { useMonthlyDebts, type DebtSources } from './useMonthlyDebts';

interface Props {
  bills: readonly Bill[];
  billsLoading: boolean;
  billsFailed: boolean;
  sources: DebtSources;
  /** Abre as contas cadastradas, onde a conta achada no extrato vira conta. */
  onRegister: () => void;
}

const SITUATION: Record<MonthDebtItem['status'], string> = {
  a_vencer: '', atrasada: 'Atrasada', a_conferir: 'Sem pagamento registrado', paga: 'Paga',
};
const TONE: Record<MonthDebtItem['status'], string> = {
  a_vencer: '', atrasada: 'text-[var(--q-badge-danger-fg)]', a_conferir: 'text-[var(--q-badge-warning-fg)]', paga: 'text-[var(--q-badge-success-fg)]',
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Quanto a pessoa já deve em cada um dos próximos 12 meses, e de onde vem. */
export function MonthlyDebtView({ bills, billsLoading, billsFailed, sources, onRegister }: Props) {
  const [hidden, setHidden] = useState<string[]>(readHidden);
  const [picked, setPicked] = useState<string | null>(null);
  const detail = useRef<HTMLElement>(null);
  const { status, debts } = useMonthlyDebts(bills, billsLoading, billsFailed, sources, hidden);
  const maxCents = useMemo(() => Math.max(0, ...(debts?.months.map(m => m.totalCents) ?? [])), [debts]);

  const pick = (value: string) => {
    setPicked(value);
    // Numa coluna só, o detalhe fica abaixo da lista: leva a pessoa até ele.
    if (window.innerWidth < 1024) detail.current?.scrollIntoView({ block: 'start' });
  };

  if (status === 'loading') return <ModuleLoading label="Somando os meses" />;
  if (!debts) {
    return (
      <p role="alert" className={`${moduleCard} p-4 text-sm text-quantum-fg`}>
        Não foi possível somar os meses, porque parte dos dados não carregou. Abra a tela de novo em alguns minutos.
      </p>
    );
  }
  const month = debts.months.find(m => m.month === (picked ?? debts.focusMonth)) ?? debts.months[0]!;
  const title = `${capital(monthName(month.month))} de ${month.month.slice(0, 4)}`;
  const hide = (key: string) => { const next = [...hidden, key]; setHidden(next); writeHidden(next); };

  if (maxCents === 0) {
    return <ModuleEmpty icon={CalendarCheck} message="Nada a pagar nos próximos 12 meses." hint="Importe o extrato e a fatura ou cadastre uma conta para ver o total de cada mês." />;
  }

  return (
    <ModuleColumns>
      <ModuleColumn>
        <section aria-label="Total de cada mês" data-testid="divida-meses" className={`${moduleCard} overflow-hidden`}>
          <h2 className="border-b border-quantum-border px-4 py-3 text-sm font-semibold text-quantum-fg">Próximos 12 meses</h2>
          <ul className="p-2">
            {debts.months.map(m => (
              <li key={m.month}>
                <button type="button" aria-pressed={m.month === month.month} onClick={() => pick(m.month)}
                  className={`grid min-h-11 w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                    m.month === month.month ? 'bg-quantum-accentDim font-semibold text-quantum-fg' : 'text-quantum-fg hover:bg-quantum-cardHover'
                  }`}>
                  <span><span className="sr-only">{monthName(m.month)} de {m.month.slice(0, 4)}</span><span aria-hidden="true">{capital(monthName(m.month).slice(0, 3))}/{m.month.slice(2, 4)}</span></span>
                  <DebtBar month={m} maxCents={maxCents} />
                  <span className="min-w-24 text-right tabular-nums">{formatBRL(m.totalCents)}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="border-t border-quantum-border px-4 py-3 text-xs text-quantum-fgMuted">
            Nos meses à frente, o cartão mostra só as parcelas já compradas. Compras novas ainda vão somar.
          </p>
        </section>
      </ModuleColumn>

      <ModuleColumn>
        <section ref={detail} aria-label={title} aria-live="polite" data-testid="divida-detalhe" className={`${moduleCard} scroll-mt-20 overflow-hidden`}>
          <div className="space-y-4 p-4">
            <div>
              <h2 className="text-sm font-semibold text-quantum-fg">{title}</h2>
              <p className="mt-1 text-[28px] font-semibold leading-8 tabular-nums text-quantum-fg [overflow-wrap:anywhere]">{formatBRL(month.totalCents)}</p>
              {debtBasis(month) && <p className="mt-1 text-[13px] text-quantum-fgMuted">{debtBasis(month)}</p>}
            </div>
            {month.totalCents > 0 && <><DebtBar month={month} /><DebtLegend month={month} /></>}
          </div>
          {DEBT_GROUPS.map(group => {
            const items = month.items.filter(i => i.group === group);
            return items.length > 0 && (
              <div key={group} className="border-t border-quantum-border">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
                  <h3 className="text-[13px] font-semibold text-quantum-fg">{GROUP_LABEL[group]}</h3>
                  {group === 'prevista' && <button type="button" onClick={onRegister} className={`${moduleSecondaryButton} min-h-11 px-3 text-[13px]`}>Cadastrar</button>}
                </div>
                <ul>
                  {items.map(item => (
                    <li key={item.key} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="w-11 shrink-0 text-[13px] tabular-nums text-quantum-fgMuted">{shortDate(item.dueDate)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-quantum-fg [overflow-wrap:anywhere]">{item.description}</p>
                        <p className="text-xs text-quantum-fgMuted">
                          {item.detail}
                          {SITUATION[item.status] && <span className={`font-medium ${TONE[item.status]}`}> · {SITUATION[item.status]}</span>}
                        </p>
                      </div>
                      <p className="text-right text-sm font-semibold tabular-nums text-quantum-fg">{formatBRL(item.cents)}</p>
                      {item.hideKey && (
                        <button type="button" onClick={() => hide(item.hideKey!)} aria-label={`Tirar ${item.description} da soma: não é conta`} title="Não é conta"
                          className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <div className="space-y-1 border-t border-quantum-border px-4 py-3 text-xs text-quantum-fgMuted empty:hidden">
            {debts.sameAsDebt.map(s => <p key={s.label}>{s.label} ficou fora da soma: tem o valor da parcela de {s.debtName}, que já está contada.</p>)}
            {debts.uncheckedBefore > 0 && month.month === debts.months[0]!.month && (
              <p>{debts.uncheckedBefore === 1 ? 'Uma conta de mês anterior está' : `${debts.uncheckedBefore} contas de meses anteriores estão`} sem pagamento registrado e fora da soma. Confira em Este mês.</p>
            )}
            {hidden.length > 0 && <p>O que você tirou da soma pode voltar em Contas cadastradas, em «Contas que se repetem».</p>}
          </div>
        </section>
      </ModuleColumn>
    </ModuleColumns>
  );
}
