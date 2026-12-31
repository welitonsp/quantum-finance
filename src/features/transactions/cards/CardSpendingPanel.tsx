// Aba Gastos de Cartões: para onde foi o dinheiro do cartão, por categoria e por
// loja, com a evolução das faturas e as compras de cada grupo a um toque.
// Só leitura; os números vêm das mesmas faturas da tela de faturas (cardStatement).
//
// Referências: rosca e barras com toque para abrir os lançamentos (Monarch),
// troca entre categoria e loja (Revolut), mês contra mês anterior e lista do
// maior para o menor (Copilot), Mercado e Restaurantes separados e pequenos
// gastos de até R$ 30 (Itaú). Ritmo dia a dia (Copilot), compras em dobro
// (Rocket Money) e trocar a categoria no próprio lançamento (Itaú, Monarch).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, CircleHelp, Coffee, CreditCard, Globe, Layers, Pencil, Smartphone, Store, TriangleAlert, User } from 'lucide-react';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { ModuleColumn, ModuleColumns, moduleCard } from '../../../shared/components/ui/ModuleLayout';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionAbsCentavos, isIncome } from '../../../utils/transactionUtils';
import { buildCardStatement } from '../../../lib/cardStatement';
import { invoiceCompetenciaForDate } from '../../../lib/cardProjection';
import { changePct } from '../../../lib/cardInsights';
import { invoiceMonthLabel, valueTicks } from '../../../lib/cardCharts';
import { invoicesInPeriod, merchantKey, merchantLabel, topMerchants } from '../../../lib/cardMerchants';
import {
  aboveUsual, biggestChanges, cardSpending, groupResolver, invoicePace, isInstallmentPurchase, LANCHES, MERCADO,
  OUTROS_ALIMENTACAO, purchasesToCheck, SEM_CATEGORIA, spendByInvoice, spentInvoices, usualByGroup,
} from '../../../lib/cardSpending';
import { cardPeople, PAY_WAYS, payWayOf, whoAndHow, type CardPeople, type PayWay } from '../../../lib/cardPeople';
import { PaceChart } from '../../../shared/components/ui/PaceChart';
import CardBudget from './CardBudget';
import CardSubscriptions from './CardSubscriptions';
import ChangeCategorySheet, { type CategoryChange } from './ChangeCategorySheet';
import { InvoiceColumns, SpendDonut } from './CardSpendingCharts';
import { REST_COLOR, spendColors, spendIcon } from './spendStyles';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const compras = (n: number) => `${n} ${n === 1 ? 'compra' : 'compras'}`;

type Period = 'fatura' | 6 | 12;
const PERIODS: { id: Period; label: string }[] = [
  { id: 'fatura', label: 'Fatura' }, { id: 6, label: '6 meses' }, { id: 12, label: '12 meses' },
];
type Drill = { kind: 'categoria' | 'loja' | 'pessoa' | 'forma'; id: string; name: string };
/** Compras sem dono na fatura: serviços do banco e lançamentos feitos à mão. */
const NO_PERSON = 'sem-nome';
const WAY_ICON: Record<PayWay, typeof User> = { carteira_digital: Smartphone, virtual: Globe, cartao_senha: CreditCard, sem_simbolo: CircleHelp };
const MAX_SLICES = 6;
const FIRST_ROWS = 7;
const FIRST_PURCHASES = 10;

function Segmented<T extends string | number>({ label, options, value, onChange }: {
  label: string; options: readonly { id: T; label: string }[]; value: T; onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-xl border border-quantum-border bg-quantum-bgSecondary p-1">
      {options.map(o => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 flex-1 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
            value === o.id ? 'bg-quantum-card text-quantum-fg shadow-sm' : 'text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** "R$ 120,00 a mais que nov/26 (+15%)". */
function Change({ value, base, label }: { value: number; base: number; label: string }) {
  const diff = value - base;
  if (diff === 0) return <span className="text-quantum-fgMuted">igual a {label}</span>;
  const pct = changePct(value, base);
  const Icon = diff > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 ${diff > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {brl(Math.abs(diff))} {diff > 0 ? 'a mais' : 'a menos'} que {label}{pct !== null ? ` (${diff > 0 ? '+' : '−'}${Math.abs(pct)}%)` : ''}
    </span>
  );
}

function PurchaseList({ purchases, label, people, onEdit }: {
  purchases: readonly Transaction[]; label: string; people: CardPeople; onEdit: ((tx: Transaction) => void) | undefined;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? purchases : purchases.slice(0, FIRST_PURCHASES);
  return (
    <>
      <ul aria-label={label} className="divide-y divide-quantum-border">
        {shown.map(tx => {
          const credit = isIncome(tx.type);
          const who = whoAndHow(tx, people);
          const body = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-quantum-fg">{tx.description}</span>
                <span className="block text-xs text-quantum-fgMuted">{diaMes(String(tx.date))} · {tx.category ?? 'Diversos'}</span>
                {who && <span className="block text-xs text-quantum-fgMuted" title={who.title}>{who.label}{tx.cardFinal ? ` · final ${tx.cardFinal}` : ''}</span>}
              </span>
              <span className={`shrink-0 font-semibold tabular-nums ${credit ? 'text-emerald-400' : 'text-quantum-fg'}`}>
                {credit ? '−' : ''}{brl(getTransactionAbsCentavos(tx))}
              </span>
            </>
          );
          return (
            <li key={tx.id} className="text-sm">
              {onEdit && !credit ? (
                <button type="button" onClick={() => onEdit(tx)} className="flex min-h-11 w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-quantum-cardHover">
                  {body}
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-quantum-fgMuted" />
                  <span className="sr-only">Trocar categoria</span>
                </button>
              ) : <div className="flex items-center gap-3 py-2.5">{body}{onEdit && <span className="w-3.5" />}</div>}
            </li>
          );
        })}
      </ul>
      {purchases.length > shown.length && (
        <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full text-sm font-semibold text-quantum-accent">
          Ver os {purchases.length} lançamentos
        </button>
      )}
    </>
  );
}

interface RowProps {
  name: string; cents: number; pct: number; hint: React.ReactNode; color: string;
  icon: React.ReactNode; max: number; usual?: number; onOpen: () => void;
}

function SpendRow({ name, cents, pct, hint, color, icon, max, usual, onOpen }: RowProps) {
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition-colors hover:bg-quantum-cardHover">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-quantum-fg"
          style={{ background: `color-mix(in srgb, ${color} 22%, transparent)` }}>
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2 text-sm">
            <span className="min-w-0 truncate font-semibold text-quantum-fg">{name}</span>
            <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">{cents < 0 ? '−' : ''}{brl(Math.abs(cents))}</span>
          </span>
          <span aria-hidden="true" className="relative my-1.5 block h-1.5 rounded-full bg-quantum-bgSecondary">
            <span className="block h-full rounded-full" style={{ width: `${cents > 0 && max > 0 ? Math.max(2, (cents / max) * 100) : 0}%`, background: color }} />
            {usual !== undefined && usual > 0 && max > 0 && (
              <span className="absolute -inset-y-1 w-0.5 rounded bg-quantum-fg" style={{ left: `calc(${Math.min(100, (usual / max) * 100)}% - 1px)` }} />
            )}
          </span>
          <span className="flex items-baseline justify-between gap-2 text-xs text-quantum-fgMuted">
            <span className="min-w-0">{hint}</span>
            <span className="shrink-0 tabular-nums">{pct}%</span>
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
      </button>
    </li>
  );
}

interface Props {
  card: CreditCardWithMetrics;
  transactions: readonly Transaction[];
  todayISO: string;
  /** Categorias de despesa oferecidas na troca. */
  categories?: readonly string[];
  /** Grava a troca de categoria. Sem ela, os lançamentos são só leitura. */
  onChangeCategory?: (change: CategoryChange) => Promise<void>;
  budgets?: React.ComponentProps<typeof CardBudget>['budgets'];
  onCreateBudget?: (category: string, targetCents: number) => Promise<void>;
}

export default function CardSpendingPanel({ card, transactions, todayISO, categories = [], onChangeCategory, budgets = [], onCreateBudget }: Props) {
  const [period, setPeriod] = useState<Period>('fatura');
  const [chosen, setChosen] = useState<string | null>(null);
  const [view, setView] = useState<'categorias' | 'lojas'>('categorias');
  const [drill, setDrill] = useState<Drill | null>(null);
  const [allRows, setAllRows] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (drill) backRef.current?.focus(); }, [drill]);

  const base = useMemo(() => {
    const statement = buildCardStatement({
      cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, transactions, todayISO,
    });
    const invoices = spentInvoices(statement);
    const latest = invoices[0];
    const year = latest ? invoicesInPeriod(invoices, latest.competencia, 12) : [];
    const groupOf = groupResolver(statement);
    const people = cardPeople(transactions.filter(tx => tx.cardId === card.id));
    return { statement, invoices, latest, year, groupOf, people, colorOf: spendColors(cardSpending(year, groupOf).lines.map(l => l.name)) };
  }, [card.id, card.closingDay, card.dueDay, transactions, todayISO]);
  const { invoices, latest, year, groupOf, colorOf, people } = base;

  if (!latest) {
    return (
      <p role="status" className={`${moduleCard} p-4 text-sm text-quantum-fgMuted`}>
        Nenhuma compra lançada neste cartão ainda. Importe o PDF da fatura em Importar, escolhendo o cartão, e os gastos aparecem aqui.
      </p>
    );
  }

  const selected = invoices.find(i => i.competencia === chosen) ?? latest;
  const index = invoices.indexOf(selected);
  const older = invoices[index + 1];
  const newer = invoices[index - 1];
  const single = period === 'fatura';
  const inPeriod = single ? [selected] : invoicesInPeriod(invoices, latest.competencia, period);
  // A fatura aberta ainda recebe compras: comparar com uma fechada enganaria.
  const open = single && selected.status === 'aberta';
  const previous = single && !open && older && invoicesInPeriod(invoices, selected.competencia, 2).includes(older) ? older : null;
  const spending = cardSpending(inPeriod, groupOf, previous);
  const shops = topMerchants(inPeriod, Infinity);
  const personKey = (tx: Transaction) => people.personOf(tx)?.id ?? NO_PERSON;
  const wayKey = (tx: Transaction) => payWayOf(tx) ?? 'sem_simbolo';
  const byPerson = cardSpending(inPeriod, personKey, previous).lines;
  const byWay = cardSpending(inPeriod, wayKey, previous).lines;
  const previousLabel = previous ? invoiceMonthLabel(previous) : '';
  const periodLabel = single ? `Fatura de ${invoiceMonthLabel(selected)}` : `Últimas ${inPeriod.length} faturas`;
  const active = new Set(inPeriod.map(i => i.competencia));
  const pick = (competencia: string) => { setChosen(competencia); setPeriod('fatura'); };
  const openDrill = (next: Drill) => setDrill(next);
  const onEdit = onChangeCategory ? setEditing : undefined;
  const sheet = editing && onChangeCategory && (
    <ChangeCategorySheet
      key={editing.id}
      tx={editing}
      storeName={merchantLabel(merchantKey(editing.description))}
      sameStore={base.statement.flatMap(i => i.purchases).filter(tx => !isIncome(tx.type) && merchantKey(tx.description) === merchantKey(editing.description))}
      categories={categories}
      onSave={onChangeCategory}
      onClose={() => setEditing(null)}
    />
  );

  const picker = (
    <div className="space-y-3">
      <Segmented label="Período dos gastos" options={PERIODS} value={period} onChange={setPeriod} />
      {single && (
        <div className="flex items-center justify-between">
          <button type="button" disabled={!older} onClick={() => older && pick(older.competencia)} aria-label="Fatura anterior"
            className="grid h-11 w-11 place-items-center rounded-xl text-quantum-fg hover:bg-quantum-cardHover disabled:opacity-30">
            <ChevronLeft aria-hidden="true" className="h-5 w-5" />
          </button>
          <p aria-live="polite" className="text-sm font-semibold text-quantum-fg">
            {periodLabel}{open && <span className="font-normal text-quantum-fgMuted"> · ainda aberta</span>}
          </p>
          <button type="button" disabled={!newer} onClick={() => newer && pick(newer.competencia)} aria-label="Próxima fatura"
            className="grid h-11 w-11 place-items-center rounded-xl text-quantum-fg hover:bg-quantum-cardHover disabled:opacity-30">
            <ChevronRight aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>
      )}
    </div>
  );

  if (drill) {
    const keys: Record<Drill['kind'], (tx: Transaction) => string> = {
      categoria: groupOf, loja: tx => merchantKey(tx.description), pessoa: personKey, forma: wayKey,
    };
    const matches = (tx: Transaction) => keys[drill.kind](tx) === drill.id;
    const keyOf = (tx: Transaction) => (matches(tx) ? drill.id : '');
    const line = cardSpending(inPeriod, keyOf, previous).lines.find(l => l.name === drill.id);
    const cents = line?.cents ?? 0;
    const lines = { categoria: spending.lines, pessoa: byPerson, forma: byWay };
    const pct = drill.kind === 'loja'
      ? shops.top.find(s => s.key === drill.id)?.sharePct ?? null
      : lines[drill.kind].find(l => l.name === drill.id)?.sharePct ?? 0;
    const drillShops = topMerchants(inPeriod.map(i => ({ ...i, purchases: i.purchases.filter(matches) })), 5);
    const color = drill.kind === 'categoria' ? colorOf(drill.id) : 'var(--q-accent)';
    const splitFood = drill.kind === 'categoria' && [MERCADO, LANCHES, OUTROS_ALIMENTACAO].includes(drill.id);
    return (
      <section aria-label={`Gastos em ${drill.name}`} className="space-y-4">
        <button ref={backRef} type="button" onClick={() => setDrill(null)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg pr-3 text-sm font-semibold text-quantum-accent">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" /> Todos os gastos
        </button>
        <ModuleColumns>
          <ModuleColumn>
            <div className={`${moduleCard} space-y-4 p-4`}>
              {picker}
              <div>
                <h2 className="text-sm text-quantum-fgMuted">{drill.name}</h2>
                <p className="text-3xl font-semibold tabular-nums tracking-tight text-quantum-fg">{cents < 0 ? '−' : ''}{brl(Math.abs(cents))}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-quantum-fgMuted">
                  <span>{compras(line?.count ?? 0)}{pct !== null && ` · ${pct}% do gasto`}</span>
                  {previous && line && <Change value={cents} base={line.previousCents ?? 0} label={previousLabel} />}
                  {!single && <span>{brl(Math.round(cents / inPeriod.length))} por fatura, em média</span>}
                </p>
              </div>
              <InvoiceColumns label={`${drill.name} em cada fatura`} months={spendByInvoice(year, keyOf, drill.id)} active={active} color={color} onPick={pick} />
              {splitFood && (
                <p className="text-xs text-quantum-fgMuted">Alimentação é separada aqui pelo nome da loja. A categoria gravada em cada compra não muda.</p>
              )}
            </div>
            {drill.kind !== 'loja' && drillShops.top.length > 1 && (
              <div className={`${moduleCard} p-4`}>
                <h3 className="mb-1 text-sm font-semibold text-quantum-fg">{drill.kind === 'pessoa' ? 'Onde comprou' : 'Onde você gastou'}</h3>
                <ol aria-label={`Lojas de ${drill.name}`}>
                  {drillShops.top.map(s => (
                    <li key={s.key} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0 truncate text-quantum-fg">{s.name} <span className="text-xs text-quantum-fgMuted">· {compras(s.count)}</span></span>
                      <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">{brl(s.totalCents)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </ModuleColumn>
          <ModuleColumn>
            <div className={`${moduleCard} p-4`}>
              <h3 className="mb-1 text-sm font-semibold text-quantum-fg">Lançamentos</h3>
              {line ? <PurchaseList key={`${drill.id}-${periodLabel}`} purchases={line.purchases} people={people} onEdit={onEdit} label={`Lançamentos de ${drill.name}`} />
                : <p className="py-2 text-sm text-quantum-fgMuted">Nada em {drill.name} neste período.</p>}
            </div>
          </ModuleColumn>
        </ModuleColumns>
        {sheet}
      </section>
    );
  }

  const positive = spending.lines.filter(l => l.cents > 0);
  const head = positive.length > MAX_SLICES ? positive.slice(0, MAX_SLICES - 1) : positive;
  const rest = positive.slice(head.length).reduce((s, l) => s + l.cents, 0);
  const slices = [
    ...head.map(l => ({ name: l.name, cents: l.cents, color: colorOf(l.name) })),
    ...(rest > 0 ? [{ name: 'Demais categorias', cents: rest, color: REST_COLOR }] : []),
  ];
  const rows = allRows ? spending.lines : spending.lines.slice(0, FIRST_ROWS);
  const uncategorized = spending.lines.find(l => l.name === SEM_CATEGORIA && l.cents > 0);
  const changes = previous ? biggestChanges(spending.lines, cardSpending([previous], groupOf).lines) : null;
  const average = Math.round(spending.totalCents / inPeriod.length);
  // O normal da pessoa: média de até 6 faturas anteriores à que está na tela.
  const before = single ? invoicesInPeriod(invoices, selected.competencia, 7).filter(i => i !== selected) : [];
  const usual = usualByGroup(before, groupOf);
  const above = usual ? aboveUsual(spending.lines, usual).filter(l => l.name !== SEM_CATEGORIA).slice(0, 2) : [];
  const toCheck = single ? purchasesToCheck(selected, invoices) : [];
  const barMax = Math.max(positive[0]?.cents ?? 0, ...rows.map(l => usual?.get(l.name) ?? 0));
  const pace = single ? invoicePace(selected, open ? todayISO : undefined) : [];
  const neighbor = older && invoicesInPeriod(invoices, selected.competencia, 2).includes(older) ? older : null;
  const olderPace = single && neighbor ? invoicePace(neighbor) : null;
  const sameDay = olderPace ? olderPace[Math.min(pace.length, olderPace.length) - 1]! : null;
  const dayOf = (day: number) => {
    const d = new Date(`${selected.startDateISO}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + day - 1);
    return diaMes(d.toISOString());
  };
  const paceDays = Math.max(invoicePace(selected).length, olderPace?.length ?? 0);
  const installments = single ? selected.purchases.filter(tx => !isIncome(tx.type) && isInstallmentPurchase(tx)) : [];
  const installmentCents = installments.reduce((s, tx) => s + getTransactionAbsCentavos(tx), 0);

  return (
    <section aria-label={`Gastos do cartão ${card.name}`} className="space-y-4">
      <ModuleColumns>
        <ModuleColumn>
          <div className={`${moduleCard} space-y-4 p-4`}>
            {picker}
            <div className="text-center">
              <p className="text-xs text-quantum-fgMuted">{single ? 'Você gastou' : `Você gastou nas ${inPeriod.length} faturas`}</p>
              <p className="text-4xl font-semibold tabular-nums tracking-tight text-quantum-fg">{brl(spending.totalCents)}</p>
              <p className="mt-1 text-xs text-quantum-fgMuted">
                {previous && spending.previousTotalCents !== null
                  ? <Change value={spending.totalCents} base={spending.previousTotalCents} label={previousLabel} />
                  : open && neighbor && sameDay !== null ? <Change value={spending.totalCents} base={sameDay} label={`${invoiceMonthLabel(neighbor)} até este dia`} />
                    : single ? compras(spending.purchaseCount) : `${brl(average)} por fatura, em média`}
              </p>
            </div>
            <InvoiceColumns label="Gasto em cada fatura" months={spendByInvoice(year, groupOf)} active={active} onPick={pick} />
          </div>

          <div className={`${moduleCard} p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-quantum-fg">Onde você mais gasta</h2>
              <Segmented label="Ver gastos por" value={view} onChange={v => { setView(v); setAllRows(false); }}
                options={[{ id: 'categorias', label: 'Categorias' }, { id: 'lojas', label: 'Lojas' }]} />
            </div>
            {view === 'categorias' ? (
              <div className="grid gap-4 md:grid-cols-[minmax(0,15rem)_1fr] md:items-start md:gap-8 lg:grid-cols-1 lg:gap-4">
                <SpendDonut slices={slices} totalCents={spending.totalCents} caption={single ? 'Total' : `${inPeriod.length} faturas`}
                  onPick={name => (name === 'Demais categorias' ? setAllRows(true) : openDrill({ kind: 'categoria', id: name, name }))} />
                <div>
                  <ol aria-label="Gastos por categoria">
                    {rows.map(l => {
                      const Icon = spendIcon(l.name);
                      const diff = l.previousCents === null ? 0 : l.cents - l.previousCents;
                      return (
                        <SpendRow key={l.name} name={l.name} cents={l.cents} pct={l.sharePct} color={colorOf(l.name)} max={barMax} {...(usual ? { usual: usual.get(l.name) ?? 0 } : {})}
                          icon={<Icon className="h-5 w-5" />} onOpen={() => openDrill({ kind: 'categoria', id: l.name, name: l.name })}
                          hint={<>
                            {l.count > 0 ? compras(l.count) : 'estornos'}
                            {diff !== 0 && <span className={diff > 0 ? 'text-rose-400' : 'text-emerald-400'}> · {brl(Math.abs(diff))} {diff > 0 ? 'a mais' : 'a menos'}</span>}
                          </>} />
                      );
                    })}
                  </ol>
                  {usual && <p className="pt-1 text-xs text-quantum-fgMuted">O traço em cada barra marca a sua média das {before.length} faturas anteriores.</p>}
                  {spending.lines.length > rows.length && (
                    <button type="button" onClick={() => setAllRows(true)} className="min-h-11 w-full text-sm font-semibold text-quantum-accent">
                      Ver as {spending.lines.length} categorias
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                <ol aria-label="Gastos por loja">
                  {(allRows ? shops.top : shops.top.slice(0, FIRST_ROWS)).map(s => (
                    <SpendRow key={s.key} name={s.name} cents={s.totalCents} pct={s.sharePct} color="var(--q-accent)" max={shops.top[0]?.totalCents ?? 0}
                      icon={<Store className="h-5 w-5" />} hint={`${compras(s.count)} · ${brl(s.averageCents)} em média`}
                      onOpen={() => openDrill({ kind: 'loja', id: s.key, name: s.name })} />
                  ))}
                </ol>
                {!allRows && shops.top.length > FIRST_ROWS && (
                  <button type="button" onClick={() => setAllRows(true)} className="min-h-11 w-full text-sm font-semibold text-quantum-accent">
                    Ver as {shops.top.length} lojas
                  </button>
                )}
              </>
            )}
            {uncategorized && view === 'categorias' && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-quantum-bgSecondary p-3 text-xs text-quantum-fg">
                <CircleHelp aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-quantum-gold" />
                <p>
                  <strong className="tabular-nums">{brl(uncategorized.cents)}</strong> em {compras(uncategorized.count)} ({uncategorized.sharePct}%) ainda sem categoria.
                  {onEdit && (
                    <button type="button" onClick={() => openDrill({ kind: 'categoria', id: SEM_CATEGORIA, name: SEM_CATEGORIA })}
                      className="mt-1 block min-h-11 font-semibold text-quantum-accent">Classificar agora</button>
                  )}
                </p>
              </div>
            )}
          </div>

          {people.people.length > 0 && (
            <section aria-label="Como foi pago" className={`${moduleCard} p-4`}>
              <h2 className="text-base font-semibold text-quantum-fg">Como foi pago</h2>
              <ol aria-label="Gastos por forma de pagamento">
                {byWay.map(l => {
                  const way = l.name as PayWay;
                  const Icon = WAY_ICON[way];
                  return (
                    <SpendRow key={way} name={PAY_WAYS[way].label} cents={l.cents} pct={l.sharePct} color="var(--q-chart-1)" max={byWay[0]?.cents ?? 0}
                      icon={<Icon className="h-5 w-5" />} hint={l.count > 0 ? compras(l.count) : 'estornos'}
                      onOpen={() => openDrill({ kind: 'forma', id: way, name: PAY_WAYS[way].label })} />
                  );
                })}
              </ol>
              <p className="pt-1 text-xs text-quantum-fgMuted">Sai do símbolo ao lado de cada compra na fatura. O cartão virtual é o usado em compras online.</p>
            </section>
          )}
        </ModuleColumn>
        <ModuleColumn>
          {people.people.length > 0 && (
            <section aria-label="Quem comprou" className={`${moduleCard} p-4`}>
              <h2 className="text-base font-semibold text-quantum-fg">Quem comprou</h2>
              <ol aria-label="Gastos por pessoa">
                {byPerson.map(l => {
                  const person = people.people.find(p => p.id === l.name);
                  const name = person?.label ?? 'Sem nome na fatura';
                  const finals = [...new Set(l.purchases.flatMap(tx => (tx.cardFinal ? [tx.cardFinal] : [])))].sort();
                  return (
                    <SpendRow key={l.name} name={name} cents={l.cents} pct={l.sharePct} color="var(--q-accent)" max={byPerson[0]?.cents ?? 0}
                      icon={<User className="h-5 w-5" />} onOpen={() => openDrill({ kind: 'pessoa', id: l.name, name })}
                      hint={`${l.count > 0 ? compras(l.count) : 'estornos'}${finals.length > 0 ? ` · ${finals.length === 1 ? 'final' : 'finais'} ${finals.join(', ')}` : ''}`} />
                  );
                })}
              </ol>
              <p className="pt-1 text-xs text-quantum-fgMuted">Nome e final saem da fatura importada.</p>
            </section>
          )}

          {single && pace.length > 1 && (
            <section aria-label="Ritmo da fatura" className={`${moduleCard} flex !grow-[3] flex-col p-4`}>
              <h2 className="text-base font-semibold text-quantum-fg">Ritmo da fatura</h2>
              <p className="mt-0.5 text-xs text-quantum-fgMuted">Quanto já tinha sido gasto em cada dia. Passe o dedo para ver o valor.</p>
              <PaceChart
                current={pace} currentName={invoiceMonthLabel(selected)}
                previous={olderPace} previousName={neighbor ? invoiceMonthLabel(neighbor) : 'Fatura anterior'}
                days={paceDays} dayLabel={dayOf} axis={[dayOf(1), dayOf(Math.round(paceDays / 2)), dayOf(paceDays)]}
                ticks={valueTicks(Math.max(0, ...pace, ...(olderPace ?? [])))}
              />
            </section>
          )}

          {(toCheck.length > 0 || above.length > 0) && (
            <section aria-label="Vale conferir" className={`${moduleCard} p-4`}>
              <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-quantum-fg">
                <TriangleAlert aria-hidden="true" className="h-4 w-4 text-quantum-gold" /> Vale conferir
              </h2>
              <ul className="divide-y divide-quantum-border text-sm text-quantum-fg">
                {toCheck.slice(0, 4).map(({ tx, reason, times, averageCents }) => (
                  <li key={tx.id}>
                    <button type="button" onClick={() => openDrill({ kind: 'loja', id: merchantKey(tx.description), name: merchantLabel(merchantKey(tx.description)) })}
                      className="flex min-h-11 w-full items-center gap-3 py-2.5 text-left hover:bg-quantum-cardHover">
                      <span className="min-w-0 flex-1">
                        <strong className="font-semibold">{merchantLabel(merchantKey(tx.description))}</strong>
                        {reason === 'repetida'
                          ? `: ${times} cobranças iguais de ${brl(getTransactionAbsCentavos(tx))} em ${diaMes(String(tx.date))}.`
                          : `: ${brl(getTransactionAbsCentavos(tx))} em ${diaMes(String(tx.date))}, e a sua média ali é ${brl(averageCents)}.`}
                      </span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
                    </button>
                  </li>
                ))}
                {above.map(l => (
                  <li key={l.name}>
                    <button type="button" onClick={() => openDrill({ kind: 'categoria', id: l.name, name: l.name })}
                      className="flex min-h-11 w-full items-center gap-3 py-2.5 text-left hover:bg-quantum-cardHover">
                      <span className="min-w-0 flex-1"><strong className="font-semibold">{l.name}</strong> está {brl(l.cents - l.usualCents)} acima da sua média de {brl(l.usualCents)}.</span>
                      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(changes?.up || changes?.down || shops.small.count > 0 || installmentCents > 0) && (
            <div className={`${moduleCard} p-4`}>
              <h2 className="mb-1 text-sm font-semibold text-quantum-fg">{changes ? `O que mudou desde ${previousLabel}` : 'Vale notar'}</h2>
              <ul className="space-y-2.5 pt-1 text-sm text-quantum-fg">
                {changes?.up && (
                  <li className="flex gap-2.5"><ArrowUpRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <span><strong>{changes.up.name}</strong> foi o que mais subiu: {brl(changes.up.diffCents)} a mais.</span></li>
                )}
                {changes?.down && (
                  <li className="flex gap-2.5"><ArrowDownRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                    <span><strong>{changes.down.name}</strong> foi o que mais caiu: {brl(-changes.down.diffCents)} a menos.</span></li>
                )}
                {installmentCents > 0 && (
                  <li className="flex gap-2.5"><Layers aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-quantum-accent" />
                    <span>Parcelas nesta fatura: {installments.length}, somando <strong className="tabular-nums">{brl(installmentCents)}</strong>.</span></li>
                )}
                {shops.small.count > 0 && (
                  <li className="flex gap-2.5"><Coffee aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-quantum-gold" />
                    <span>Compras de até {brl(shops.small.limitCents)}: {shops.small.count}, somando <strong className="tabular-nums">{brl(shops.small.totalCents)}</strong>.</span></li>
                )}
              </ul>
            </div>
          )}

          <CardBudget transactions={transactions} budgets={budgets} cardId={card.id} todayISO={todayISO} {...(onCreateBudget ? { onCreateBudget } : {})} />

          <CardSubscriptions invoices={base.statement} currentCompetencia={invoiceCompetenciaForDate(todayISO, card.closingDay)} />
        </ModuleColumn>
      </ModuleColumns>

      <p className="text-xs text-quantum-fgMuted">
        Soma as compras de cada fatura e desconta os estornos. O pagamento da fatura não conta como gasto, e cada parcela entra na fatura em que é cobrada.
      </p>
      {sheet}
    </section>
  );
}
