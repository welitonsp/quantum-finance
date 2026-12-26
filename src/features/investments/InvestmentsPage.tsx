import { useMemo, useState } from 'react';
import { ChevronRight, Plus, Trash2, TrendingUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { useAccounts } from '../../hooks/useAccounts';
import { BottomSheet } from '../../shared/components/ui/BottomSheet';
import {
  ModuleEmpty, ModuleHeader, ModuleLoading, ModulePage, moduleCard, modulePrimaryButton, moduleSecondaryButton,
} from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, fromCentavos, type Centavos } from '../../shared/types/money';
import type { Account, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import { dateBR, FlowForm, InformValueForm, NewInvestmentForm, signedBRL, type FlowKind, type NewInvestment } from './InvestmentForms';
import { buildSeries, findUnlinkedMovements, formatRate, measurePeriod, mergeSeries, type Period, type PeriodReturn } from './performance';
import { useInformedValues } from './useInformedValues';

interface Props {
  uid: string;
  transactions: Transaction[];
  historyCoverage: 'loading' | 'unavailable' | 'filtered' | 'partial' | 'complete';
  onAddTransaction: (data: Partial<Transaction>) => Promise<string>;
}

type Sheet =
  | { mode: 'new'; initial?: NewInvestment }
  | { mode: 'inform' | 'flow'; accountId: string }
  | { mode: 'link'; tx: Transaction }
  | { mode: 'remove'; accountId: string; date: string }
  | null;

const PERIODS: ReadonlyArray<{ id: Period; label: string }> = [
  { id: 'mes', label: 'Último mês' },
  { id: 'ano', label: 'Este ano' },
  { id: '12m', label: '12 meses' },
  { id: 'tudo', label: 'Desde o início' },
];
const MAX_UNLINKED = 5;

const tone = (cents: number) =>
  cents > 0 ? 'text-[var(--q-badge-success-fg)]' : cents < 0 ? 'text-[var(--q-badge-danger-fg)]' : 'text-quantum-fg';
const titleOf = (sheet: NonNullable<Sheet>, name: string) => ({
  new: 'Novo investimento', inform: `Informar saldo de ${name}`, flow: `Aporte ou resgate em ${name}`,
  link: 'Ligar a um investimento', remove: 'Apagar saldo informado',
}[sheet.mode]);
/** "APLICACAO TESOURO SELIC" → "TESOURO SELIC". */
const suggestedName = (description: string) => description.replace(/^\s*(?:aplica[cç][aã]o|aplic)\.?\s+/i, '').trim().slice(0, 80) || description;

function Result({ result }: { result: PeriodReturn }) {
  return (
    <div>
      <p className={`text-2xl font-semibold tracking-tight tabular-nums ${tone(result.gainCents)}`}>
        {result.rate === null ? signedBRL(result.gainCents) : formatRate(result.rate)}
      </p>
      <p className="mt-0.5 text-sm text-quantum-fgMuted">
        {result.rate !== null && <><span className="tabular-nums text-quantum-fg">{signedBRL(result.gainCents)}</span> </>}
        de {dateBR(result.from)} a {dateBR(result.to)}
      </p>
    </div>
  );
}

export default function InvestmentsPage({ uid, transactions, historyCoverage, onAddTransaction }: Props) {
  const { accounts, loadingAccounts, accountsLoadFailed, addAccount } = useAccounts(uid);
  const { values, loading, failed, inform, remove } = useInformedValues(uid);
  const [period, setPeriod] = useState<Period>('tudo');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [busy, setBusy] = useState(false);
  const today = todayLocalISO();
  const ready = historyCoverage === 'complete';

  const investments = useMemo(() => accounts.filter(a => a.type === 'investimento'), [accounts]);
  const series = useMemo(
    () => new Map(investments.map(a => [a.id, buildSeries(a, values, transactions)])), [investments, values, transactions]);
  const total = useMemo(
    () => investments.length > 1 ? measurePeriod(mergeSeries([...series.values()]), period, today) : null,
    [investments.length, series, period, today]);
  const unlinked = useMemo(
    () => ready ? findUnlinkedMovements(transactions, investments) : [], [ready, transactions, investments]);

  const close = () => setSheet(null);
  const selected = sheet && 'accountId' in sheet ? investments.find(a => a.id === sheet.accountId) : undefined;
  const done = (message: string) => { toast.success(message); close(); };

  const saveFlow = async (account: Account, kind: FlowKind, cents: Centavos, date: string) => {
    // «Aplicação» e «Resgate» no nome mantêm o valor fora de receitas e gastos (isInvestmentMovement).
    await onAddTransaction({
      description: `${kind === 'aporte' ? 'Aplicação' : 'Resgate'} em ${account.name}`.slice(0, 160),
      value_cents: cents, value: fromCentavos(cents), schemaVersion: 2, date, accountId: account.id,
      type: kind === 'aporte' ? 'entrada' : 'saida', category: 'Investimento', source: 'manual',
    });
    done(kind === 'aporte' ? 'Aporte registrado.' : 'Resgate registrado.');
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); } catch { toast.error('Não foi possível concluir. Tente de novo.'); } finally { setBusy(false); }
  };

  const createFrom = (tx: Transaction) => setSheet({
    mode: 'new',
    initial: { name: suggestedName(tx.description), cents: getTransactionAbsCentavos(tx), date: String(tx.date).slice(0, 10) },
  });

  const card = (account: Account) => {
    const own = series.get(account.id)!;
    const result = ready ? measurePeriod(own, period, today) : null;
    const informedDates = new Set(values.filter(v => v.accountId === account.id).map(v => v.date));
    return (
      <li key={account.id} className={`${moduleCard} p-4`} data-testid="investimento">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <h2 className="min-w-0 text-base font-semibold text-quantum-fg [overflow-wrap:anywhere]">{account.name}</h2>
          <div className="text-right max-sm:w-full max-sm:text-left">
            <p className="text-base font-semibold tabular-nums text-quantum-fg">{formatBRL(account.balance)}</p>
            <p className="text-xs text-quantum-fgMuted">
              {account.informedOn ? `saldo informado em ${dateBR(account.informedOn)}`
                : account.openingDate ? `saldo inicial de ${dateBR(account.openingDate)}` : 'sem data inicial'}
            </p>
          </div>
        </div>
        <div className="mt-3">
          {result ? <Result result={result} /> : ready && (
            <p className="text-sm text-quantum-fgMuted">
              {own.points.length < 2
                ? 'Informe o saldo que o banco mostra hoje para ver quanto rendeu.'
                : 'Faltam dois saldos dentro deste período. Escolha outro período ou informe mais um saldo.'}
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setSheet({ mode: 'inform', accountId: account.id })} aria-label={`Informar saldo de ${account.name}`}
            className={`${own.points.length < 2 ? modulePrimaryButton : moduleSecondaryButton} min-h-11`}>Informar saldo</button>
          <button type="button" onClick={() => setSheet({ mode: 'flow', accountId: account.id })} aria-label={`Registrar aporte ou resgate em ${account.name}`}
            className={`${moduleSecondaryButton} min-h-11`}>Aporte ou resgate</button>
        </div>
        {result && (
          <details className="group mt-2">
            <summary aria-label={`Ver cada saldo de ${account.name}`} className="flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-quantum-fgMuted hover:text-quantum-fg">
              <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" aria-hidden="true" /> Ver cada saldo
            </summary>
            <ul className="divide-y divide-quantum-border">
              {[...result.stretches].reverse().map(s => (
                <li key={s.to} className="flex items-center gap-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="text-quantum-fg">{dateBR(s.to)}: <span className="tabular-nums">{formatBRL(s.endCents)}</span></p>
                    <p className="text-xs text-quantum-fgMuted">
                      desde {dateBR(s.from)}{s.netFlowCents !== 0 && `, aportes menos resgates ${signedBRL(s.netFlowCents)}`}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className={`font-semibold ${tone(s.gainCents)}`}>{s.rate === null ? '—' : formatRate(s.rate)}</p>
                    <p className="text-xs text-quantum-fgMuted">{signedBRL(s.gainCents)}</p>
                  </div>
                  {informedDates.has(s.to) && (
                    <button type="button" onClick={() => setSheet({ mode: 'remove', accountId: account.id, date: s.to })}
                      aria-label={`Apagar o saldo de ${dateBR(s.to)} de ${account.name}`}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </li>
    );
  };

  const unavailable = failed || (accountsLoadFailed && accounts.length === 0);

  return (
    <ModulePage>
      <ModuleHeader
        title="Investimentos"
        subtitle="Quanto rendeu em cada período, sem contar aportes como ganho."
        icon={TrendingUp}
        actions={(
          <button type="button" onClick={() => setSheet({ mode: 'new' })} className={modulePrimaryButton}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Novo investimento
          </button>
        )}
      />

      {loadingAccounts || loading ? <ModuleLoading label="Carregando investimentos..." /> : unavailable ? (
        <div role="alert">
          <ModuleEmpty icon={TrendingUp} message="Não foi possível carregar seus investimentos"
            hint="Verifique sua conexão. O que você já cadastrou continua salvo."
            action={<button type="button" onClick={() => window.location.reload()} className={modulePrimaryButton}>Tentar de novo</button>} />
        </div>
      ) : (
        <>
          {unlinked.length > 0 && (
            <section aria-label="Achados no extrato" data-testid="movimentos-sem-investimento" className={`${moduleCard} overflow-hidden`}>
              <div className="border-b border-quantum-border px-4 py-3">
                <h2 className="text-sm font-semibold text-quantum-fg">Achados no extrato</h2>
                <p className="mt-0.5 text-sm text-quantum-fgMuted">Aplicações e resgates que ainda não estão em nenhum investimento.</p>
              </div>
              <ul className="divide-y divide-quantum-border">
                {unlinked.slice(0, MAX_UNLINKED).map(tx => (
                  <li key={tx.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="text-sm font-medium text-quantum-fg [overflow-wrap:anywhere]">{tx.description}</p>
                      <p className="text-xs text-quantum-fgMuted">{tx.type === 'saida' ? 'Aplicação' : 'Resgate'} em {dateBR(String(tx.date))}</p>
                    </div>
                    <p className="text-sm font-semibold tabular-nums text-quantum-fg">{formatBRL(getTransactionAbsCentavos(tx))}</p>
                    <div className="flex flex-wrap gap-2 max-sm:w-full">
                      {investments.length > 0 && (
                        <button type="button" onClick={() => setSheet({ mode: 'link', tx })} aria-label={`Ligar ${tx.description} a um investimento`} className={`${moduleSecondaryButton} min-h-11`}>Ligar</button>
                      )}
                      {tx.type === 'saida' && (
                        <button type="button" onClick={() => createFrom(tx)} aria-label={`Criar investimento com ${tx.description}`} className={`${moduleSecondaryButton} min-h-11`}>Criar investimento</button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              {unlinked.length > MAX_UNLINKED && <p className="border-t border-quantum-border px-4 py-3 text-sm text-quantum-fgMuted">E mais {unlinked.length - MAX_UNLINKED}, que aparecem conforme você resolve estes.</p>}
            </section>
          )}

          {investments.length === 0 ? (
            <ModuleEmpty icon={TrendingUp} message="Nenhum investimento cadastrado"
              hint="Cadastre com o valor aplicado e a data. Depois, informe o saldo uma vez por mês para ver quanto rendeu." />
          ) : (
            <>
              <div role="group" aria-label="Período" className="grid grid-cols-2 gap-1.5 rounded-xl border border-quantum-border bg-quantum-card p-1.5 sm:grid-cols-4">
                {PERIODS.map(option => (
                  <button key={option.id} type="button" aria-pressed={period === option.id} onClick={() => setPeriod(option.id)}
                    className={`min-h-11 rounded-lg px-2 text-sm font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${period === option.id ? 'bg-quantum-accentDim text-quantum-accent' : 'text-quantum-fgMuted hover:text-quantum-fg'}`}>
                    {option.label}
                  </button>
                ))}
              </div>
              {!ready && (
                <p role="status" className="text-sm text-quantum-fgMuted">
                  {historyCoverage === 'unavailable' ? 'Os lançamentos não carregaram. Sem eles, um aporte pareceria rendimento, então a rentabilidade não aparece.'
                    : 'Carregando os lançamentos para separar aporte de rendimento.'}
                </p>
              )}
              {ready && investments.length > 1 && (
                <section aria-label="Todos os investimentos" data-testid="investimentos-total" className={`${moduleCard} p-4`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-sm font-semibold text-quantum-fg">Todos os investimentos</h2>
                    <p className="text-base font-semibold tabular-nums text-quantum-fg">{formatBRL(investments.reduce((sum, a) => sum + a.balance, 0) as Centavos)}</p>
                  </div>
                  <div className="mt-2">
                    {total ? <Result result={total} /> : (
                      <p className="text-sm text-quantum-fgMuted">O resultado conjunto aparece quando todos tiverem saldo em duas datas iguais neste período.</p>
                    )}
                  </div>
                </section>
              )}
              <ul className="quantum-fill-row">{investments.map(card)}</ul>
              <details className="text-sm text-quantum-fgMuted">
                <summary className="min-h-11 cursor-pointer py-3 font-medium hover:text-quantum-fg">Como é calculado</summary>
                <p>O ganho é o saldo final menos o inicial, menos o que você aplicou, mais o que resgatou. A porcentagem compara esse ganho com o dinheiro que ficou investido, contando os dias de cada aporte. Imposto e taxa lançados no investimento já entram como desconto. Vale o saldo que você informou: se ele é bruto, o resultado também é.</p>
              </details>
            </>
          )}
        </>
      )}

      <BottomSheet open={sheet !== null} onClose={close} {...(sheet ? { title: titleOf(sheet, selected?.name ?? '') } : {})}>
        {sheet?.mode === 'new' && (
          <NewInvestmentForm initial={sheet.initial} onSave={async ({ name, cents, date }) => {
            await addAccount({ name, type: 'investimento', balance: fromCentavos(cents), openingDate: date });
            done('Investimento cadastrado.');
          }} />
        )}
        {sheet?.mode === 'inform' && selected && (
          <InformValueForm account={selected} series={series.get(selected.id)!} onSave={async (month, cents) => {
            await inform(selected.id, month, cents);
            done('Saldo salvo.');
          }} />
        )}
        {sheet?.mode === 'flow' && selected && (
          <FlowForm account={selected} onSave={(kind, cents, date) => saveFlow(selected, kind, cents, date)} />
        )}
        {sheet?.mode === 'link' && (
          <div className="space-y-3">
            <p className="text-sm text-quantum-fgMuted">
              {sheet.tx.type === 'saida' ? 'Para onde foi' : 'De onde veio'} {formatBRL(getTransactionAbsCentavos(sheet.tx))} em {dateBR(String(sheet.tx.date))}?
            </p>
            {investments.map(a => (
              <button key={a.id} type="button" disabled={busy || (a.openingDate !== undefined && String(sheet.tx.date) <= a.openingDate)}
                onClick={() => { void run(() => saveFlow(a, sheet.tx.type === 'saida' ? 'aporte' : 'resgate', getTransactionAbsCentavos(sheet.tx), String(sheet.tx.date).slice(0, 10))); }}
                className={`${moduleSecondaryButton} min-h-11 w-full`}>
                {a.name}{a.openingDate !== undefined && String(sheet.tx.date) <= a.openingDate ? ' (começou depois)' : ''}
              </button>
            ))}
          </div>
        )}
        {sheet?.mode === 'remove' && selected && (
          <div className="space-y-4">
            <p className="text-sm text-quantum-fg">Apagar o saldo de {dateBR(sheet.date)}? A rentabilidade passa a usar os outros saldos informados.</p>
            <button type="button" disabled={busy} onClick={() => { void run(async () => { await remove(selected.id, sheet.date); done('Saldo apagado.'); }); }} className={`${modulePrimaryButton} w-full`}>Apagar saldo</button>
          </div>
        )}
      </BottomSheet>
    </ModulePage>
  );
}
