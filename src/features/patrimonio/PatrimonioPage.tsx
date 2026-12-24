import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useMemo } from 'react';
import {
  Landmark, CreditCard, TrendingDown, Receipt,
  ArrowUpRight, Wallet, AlertCircle,
} from 'lucide-react';
import { useNavigation } from '../../contexts/NavigationContext';
import { useAccounts } from '../../hooks/useAccounts';
import { useCreditCards } from '../../hooks/useCreditCards';
import { useDebts } from '../../hooks/useDebts';
import { useGoals } from '../../hooks/useGoals';
import { sumAssetsCents, useAssets } from '../../hooks/useAssets';
import { DATA_BACKEND } from '../../shared/config/backend';
import AssetsSection from './AssetsSection';
import { formatBRL } from '../../shared/types/money';
import type { AccountsLiabilitiesCoverage } from '../transactions/accountsNetWorth';
import type { Centavos } from '../../shared/types/money';
import { LoadingPage } from '../../shared/components/ui';
import { SummaryTile, SummaryTiles } from '../../shared/components/ui/ModuleLayout';

interface Props {
  uid: string;
  /** Faturas a pagar de todos os cartões, já calculadas com os lançamentos. */
  cardInvoiceCents: Centavos;
  /** Só com 'complete' as faturas, as dívidas e os bens estão confirmados. */
  liabilitiesCoverage: AccountsLiabilitiesCoverage;
}

export default function PatrimonioPage({ uid, cardInvoiceCents, liabilitiesCoverage }: Props) {
  const { setCurrentPage }    = useNavigation();
  const { accounts, loadingAccounts }  = useAccounts(uid);
  const { cards, loading: loadingCards } = useCreditCards(uid);
  const { debts, loading: loadingDebts } = useDebts(uid);
  const { goals, loading: loadingGoals } = useGoals(uid);
  const assetStore = useAssets(uid);
  const { assets } = assetStore;

  const loading = loadingAccounts || loadingCards || loadingDebts || loadingGoals;

  const accountsCents = useMemo<Centavos>(
    () => accounts.reduce((acc, a) => acc + a.balance, 0) as Centavos,
    [accounts],
  );
  // Bens contam no patrimônio, mas não no saldo das contas.
  const totalAssetsCents = (accountsCents + sumAssetsCents(assets)) as Centavos;

  const activeDebts = useMemo(() => debts.filter(d => d.active), [debts]);

  const totalDebtRemainingCents = useMemo<Centavos>(
    () => activeDebts.reduce((acc, d) => acc + d.remainingCents, 0) as Centavos,
    [activeDebts],
  );

  const totalLiabilitiesCents = useMemo<Centavos>(
    () => (totalDebtRemainingCents + cardInvoiceCents) as Centavos,
    [totalDebtRemainingCents, cardInvoiceCents],
  );

  const netWorthCents = useMemo<Centavos>(
    () => (totalAssetsCents - totalLiabilitiesCents) as Centavos,
    [totalAssetsCents, totalLiabilitiesCents],
  );

  const activeGoals = useMemo(() => goals.filter(g => g.currentCents < g.targetCents), [goals]);

  if (loading) return <LoadingPage label="Carregando patrimônio..." />;

  // Mesma regra da tela Contas: sem faturas, dívidas e bens confirmados, não mostra um total errado.
  const confirmed = liabilitiesCoverage === 'complete';
  const pendingHint = liabilitiesCoverage === 'loading' ? 'Conferindo faturas, dívidas e bens' : 'Faturas, dívidas ou bens sem confirmação. Veja a tela Contas.';
  const isPositive = netWorthCents >= 0;

  const modules = [
    {
      id:          'accounts',
      icon:        Landmark,
      label:       'Contas',
      color:       'text-emerald-400',
      bg:          'bg-emerald-500/10',
      border:      'border-emerald-500/20',
      summary:     `${accounts.length} conta${accounts.length !== 1 ? 's' : ''}`,
      detail:      `Saldo total: ${formatBRL(accountsCents)}`,
    },
    {
      id:          'cards',
      icon:        CreditCard,
      label:       'Cartões',
      color:       'text-blue-400',
      bg:          'bg-blue-500/10',
      border:      'border-blue-500/20',
      summary:     `${cards.length} ${cards.length === 1 ? 'cartão' : 'cartões'}`,
      detail:      confirmed ? `Faturas a pagar: ${formatBRL(cardInvoiceCents)}` : pendingHint,
    },
    {
      id:          'debts',
      icon:        TrendingDown,
      label:       'Dívidas',
      color:       activeDebts.length > 0 ? 'text-red-400' : 'text-quantum-fgMuted',
      bg:          activeDebts.length > 0 ? 'bg-red-500/10' : 'bg-quantum-card/60',
      border:      activeDebts.length > 0 ? 'border-red-500/20' : 'border-quantum-border',
      summary:     `${activeDebts.length} dívida${activeDebts.length !== 1 ? 's' : ''} ativa${activeDebts.length !== 1 ? 's' : ''}`,
      detail:      `Total restante: ${formatBRL(totalDebtRemainingCents)}`,
    },
    {
      id:          'ir',
      icon:        Receipt,
      label:       'Imposto de Renda',
      color:       'text-amber-400',
      bg:          'bg-amber-500/10',
      border:      'border-amber-500/20',
      summary:     'Apuração de IR',
      detail:      'Informe de rendimentos e ganho de capital',
    },
  ] as const;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Wallet}
        title="Patrimônio"
        subtitle="O que você tem, o que você deve e quanto sobra"
      />

      {/* Net Worth KPIs */}
      <SummaryTiles columns={3}>
        <SummaryTile label="Total de Ativos" value={formatBRL(totalAssetsCents)} tone="green" mono
          hint={[
            `${accounts.length} conta${accounts.length !== 1 ? 's' : ''}`,
            ...(assets.length > 0 ? [`${assets.length} ${assets.length === 1 ? 'bem' : 'bens'}`] : []),
          ].join(' + ')} />
        <SummaryTile label="Total de Passivos" value={confirmed ? formatBRL(totalLiabilitiesCents) : '—'} tone="red" mono hint={confirmed ? 'Cartões + dívidas ativas' : pendingHint} />
        <SummaryTile label="Patrimônio Líquido" value={confirmed ? formatBRL(netWorthCents) : '—'} tone={isPositive ? 'green' : 'red'} mono wideOnMobile
          {...(!confirmed ? {} : !isPositive ? { hint: (
            <span className="flex items-center gap-1 text-red-400">
              <AlertCircle aria-hidden="true" className="w-3 h-3 shrink-0" />Passivos superam ativos
            </span>
          ) } : activeGoals.length > 0 ? {
            hint: `${activeGoals.length} meta${activeGoals.length !== 1 ? 's' : ''} em andamento`,
          } : {})} />
      </SummaryTiles>

      {DATA_BACKEND === 'supabase' && <AssetsSection {...assetStore} />}

      {/* Módulos */}
      <section aria-label="Módulos de patrimônio">
        <h2 className="text-sm font-semibold text-quantum-fg mb-4">Módulos</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {modules.map(({ id, icon: Icon, label, color, bg, border, summary, detail }) => (
            <button
              key={id}
              onClick={() => setCurrentPage(id)}
              className={`text-left flex items-start gap-4 p-5 rounded-xl border ${border} ${bg} hover:brightness-110 transition-colors group`}
              aria-label={`Ir para ${label}`}
            >
              <div className={`p-3 rounded-xl bg-quantum-bgSecondary ${color} shrink-0`}>
                <Icon className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-quantum-fg">{label}</p>
                <p className="text-xs font-semibold text-quantum-fgMuted mt-0.5">{summary}</p>
                <p className="text-xs text-quantum-fgMuted mt-1">{detail}</p>
              </div>
              <ArrowUpRight className="w-4 h-4 text-quantum-fgMuted group-hover:text-quantum-fg transition-colors shrink-0 mt-1" />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
