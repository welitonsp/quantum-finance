import { useMemo, useState } from 'react';
import {
  ShieldAlert, ShieldCheck, ShieldQuestion,
  TrendingDown, ChevronDown, ChevronUp, AlertTriangle,
} from 'lucide-react';
import { useAllTransactions } from '../../hooks/useAllTransactions';
import { detectarTarifas } from '../../lib/antiTarifaEngine';
import { formatBRL } from '../../shared/types/money';
import type { TarifaDetectada, TarifaRisco } from '../../lib/antiTarifaEngine';

interface Props {
  uid: string;
}

export default function AntiTarifaPage({ uid }: Props) {
  // Histórico inteiro: a lista da tela traz só os 500 mais recentes, o que
  // pode não cobrir os 12 meses e esconder tarifas antigas.
  const { transactions, loading, error, reload } = useAllTransactions(uid);
  const [janela, setJanela] = useState(12);
  const [expandido, setExpandido] = useState<string | null>(null);

  const relatorio = useMemo(
    () => detectarTarifas(transactions, janela),
    [transactions, janela],
  );

  const altoRisco = relatorio.tarifas.filter((t) => t.risco === 'alto');
  const medioRisco = relatorio.tarifas.filter((t) => t.risco === 'medio');
  const baixoRisco = relatorio.tarifas.filter((t) => t.risco === 'baixo');

  return (
    <div className="space-y-6 p-4 max-w-3xl mx-auto">
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-6 h-6 text-orange-600 dark:text-orange-400" />
          <h1 className="text-xl font-bold text-quantum-fg">Agente Anti-Tarifa</h1>
        </div>
        <select
          value={janela}
          onChange={(e) => setJanela(Number(e.target.value))}
          className="text-sm border border-quantum-border rounded-lg px-3 py-2 bg-quantum-card text-quantum-fg focus:ring-2 focus:ring-orange-500 focus:outline-none"
          aria-label="Janela de análise"
        >
          <option value={3}>Últimos 3 meses</option>
          <option value={6}>Últimos 6 meses</option>
          <option value={12}>Últimos 12 meses</option>
        </select>
      </div>

      {loading ? (
        <p role="status" className="p-8 text-center text-sm text-quantum-fgMuted">
          Carregando todo o seu histórico de lançamentos…
        </p>
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center text-sm text-red-700 dark:text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl">
          <p>Não foi possível carregar o histórico. A análise não foi feita para não sair incompleta.</p>
          <button
            type="button"
            onClick={reload}
            className="px-4 py-2 min-h-[44px] bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700 transition-colors"
          >
            Tentar de novo
          </button>
        </div>
      ) : (
      <>
      {/* Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4" data-testid="anti-tarifa-card-alto">
          <p className="text-xs font-medium uppercase tracking-wide text-red-600 dark:text-red-400">Alto Risco</p>
          <p className="text-3xl font-bold text-red-700 dark:text-red-300 mt-1">{altoRisco.length}</p>
          <p className="text-xs text-quantum-fgMuted mt-1">cobranças suspeitas</p>
        </div>
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4" data-testid="anti-tarifa-card-medio">
          <p className="text-xs font-medium uppercase tracking-wide text-amber-700 dark:text-amber-400">Médio Risco</p>
          <p className="text-3xl font-bold text-amber-700 dark:text-amber-300 mt-1">{medioRisco.length}</p>
          <p className="text-xs text-quantum-fgMuted mt-1">cobranças a monitorar</p>
        </div>
        <div className="bg-orange-500/10 border border-orange-500/20 rounded-xl p-4" data-testid="anti-tarifa-card-custo">
          <p className="text-xs font-medium uppercase tracking-wide text-orange-700 dark:text-orange-400">Custo Est. Anual</p>
          <p className="text-2xl font-bold text-orange-700 dark:text-orange-300 mt-1">
            {formatBRL(relatorio.totalEstimadoAnualCents)}
          </p>
          <p className="text-xs text-quantum-fgMuted mt-1">em possíveis tarifas</p>
        </div>
      </div>

      {/* Contexto da análise */}
      <p className="text-xs text-quantum-fgMuted">
        Analisadas <strong>{relatorio.transacoesAnalisadas}</strong> transações de saída nos últimos{' '}
        <strong>{relatorio.periodoAnalisadoMeses} meses</strong>.
        Ficam de fora cobranças que aparecem em apenas 1 mês, compras de consumo (mercado, transporte, restaurante)
        e valores acima de R$ 80,00, exceto juros, IOF, encargos e o que está na categoria Tarifas Bancárias.
        O custo anual soma só alto e médio risco.
      </p>

      {relatorio.tarifas.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="space-y-4">
          {altoRisco.length > 0 && (
            <GrupoTarifas
              titulo="Tarifas de Alto Risco"
              tarifas={altoRisco}
              risco="alto"
              expandido={expandido}
              setExpandido={setExpandido}
            />
          )}
          {medioRisco.length > 0 && (
            <GrupoTarifas
              titulo="Cobranças Suspeitas"
              tarifas={medioRisco}
              risco="medio"
              expandido={expandido}
              setExpandido={setExpandido}
            />
          )}
          {baixoRisco.length > 0 && (
            <GrupoTarifas
              titulo="Possíveis Cobranças"
              tarifas={baixoRisco}
              risco="baixo"
              expandido={expandido}
              setExpandido={setExpandido}
            />
          )}
        </div>
      )}
      </>
      )}
    </div>
  );
}

// ──────────────────────────────────────────────
// Sub-componentes
// ──────────────────────────────────────────────

const RISCO_CONFIG: Record<TarifaRisco, {
  icon: typeof ShieldAlert;
  cor: string;
  badge: string;
}> = {
  alto:  { icon: ShieldAlert,    cor: 'text-red-600 dark:text-red-400',     badge: 'bg-red-500/15 text-red-700 dark:text-red-300'     },
  medio: { icon: ShieldQuestion, cor: 'text-amber-600 dark:text-amber-400', badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  baixo: { icon: ShieldCheck,    cor: 'text-blue-600 dark:text-blue-400',   badge: 'bg-blue-500/15 text-blue-700 dark:text-blue-300'   },
};

function GrupoTarifas({
  titulo, tarifas, risco, expandido, setExpandido,
}: {
  titulo: string;
  tarifas: TarifaDetectada[];
  risco: TarifaRisco;
  expandido: string | null;
  setExpandido: (id: string | null) => void;
}) {
  const cfg = RISCO_CONFIG[risco];
  const Icon = cfg.icon;

  return (
    <section>
      <div className="flex items-center gap-2 mb-2">
        <Icon className={`w-4 h-4 ${cfg.cor}`} />
        <h2 className="text-sm font-semibold text-quantum-fg">{titulo}</h2>
        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${cfg.badge}`}>
          {tarifas.length}
        </span>
      </div>
      <div className="space-y-2">
        {tarifas.map((t) => (
          <TarifaCard
            key={t.descricaoNormalizada}
            tarifa={t}
            aberto={expandido === t.descricaoNormalizada}
            onToggle={() =>
              setExpandido(expandido === t.descricaoNormalizada ? null : t.descricaoNormalizada)
            }
          />
        ))}
      </div>
    </section>
  );
}

function TarifaCard({
  tarifa, aberto, onToggle,
}: {
  tarifa: TarifaDetectada;
  aberto: boolean;
  onToggle: () => void;
}) {
  const cfg = RISCO_CONFIG[tarifa.risco];

  return (
    <div className="bg-quantum-card border border-quantum-border rounded-xl overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-quantum-cardHover transition-colors text-left"
        onClick={onToggle}
        aria-expanded={aberto}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className={`text-xs px-2 py-0.5 rounded-full font-medium flex-shrink-0 ${cfg.badge}`}>
            {tarifa.risco.toUpperCase()}
          </span>
          <span className="text-sm font-medium text-quantum-fg truncate">
            {tarifa.descricaoExemplo}
          </span>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0 ml-3">
          <div className="text-right hidden sm:block">
            <p className="text-xs text-quantum-fgMuted">{tarifa.frequencia} meses</p>
            <p className="text-sm font-semibold text-quantum-fg">
              {formatBRL(tarifa.ultimoValorCents)}<span className="text-xs font-normal text-quantum-fgMuted">/mês</span>
            </p>
          </div>
          {aberto ? <ChevronUp className="w-4 h-4 text-quantum-fgMuted" /> : <ChevronDown className="w-4 h-4 text-quantum-fgMuted" />}
        </div>
      </button>

      {aberto && (
        <div className="border-t border-quantum-border px-4 py-4 space-y-4 bg-quantum-bgSecondary">
          {/* Linha de valores */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
            <div>
              <p className="text-xs text-quantum-fgMuted uppercase tracking-wide">Último valor</p>
              <p className="font-semibold text-quantum-fg mt-0.5">{formatBRL(tarifa.ultimoValorCents)}</p>
            </div>
            <div>
              <p className="text-xs text-quantum-fgMuted uppercase tracking-wide">Total cobrado</p>
              <p className="font-semibold text-quantum-fg mt-0.5">{formatBRL(tarifa.totalCobradoCents)}</p>
            </div>
            <div>
              <p className="text-xs text-quantum-fgMuted uppercase tracking-wide">Projeção anual</p>
              <p className="font-semibold text-orange-600 dark:text-orange-400 mt-0.5 flex items-center gap-1">
                <TrendingDown className="w-3.5 h-3.5" />
                {formatBRL(tarifa.projecaoAnualCents)}
              </p>
            </div>
          </div>

          {/* Meses de ocorrência */}
          <div>
            <p className="text-xs text-quantum-fgMuted uppercase tracking-wide mb-1.5">Aparece em</p>
            <div className="flex flex-wrap gap-1.5">
              {tarifa.meses.map((m) => (
                <span key={m} className="text-xs bg-quantum-card border border-quantum-border rounded px-2 py-0.5 text-quantum-fgMuted">
                  {m}
                </span>
              ))}
            </div>
          </div>

          {/* Razões */}
          <div>
            <p className="text-xs text-quantum-fgMuted uppercase tracking-wide mb-1.5">Por que foi detectada</p>
            <ul className="space-y-1">
              {tarifa.razoes.map((r) => (
                <li key={r} className="flex items-start gap-2 text-xs text-quantum-fgMuted">
                  <AlertTriangle className="w-3 h-3 text-amber-500 flex-shrink-0 mt-0.5" />
                  {r}
                </li>
              ))}
            </ul>
          </div>

          {/* Ação recomendada */}
          <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg text-xs text-blue-700 dark:text-blue-300">
            <strong>O que fazer:</strong> Entre em contato com seu banco e solicite o cancelamento
            desta cobrança ou a transferência para um pacote sem essa tarifa. Muitos bancos cancelam
            quando o cliente solicita explicitamente.
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="text-center py-16 text-quantum-fgMuted">
      <ShieldCheck className="w-12 h-12 mx-auto mb-4 opacity-30" />
      <p className="font-medium text-quantum-fg">Nenhuma tarifa suspeita detectada</p>
      <p className="text-sm mt-1">
        Suas transações de saída não apresentam padrão recorrente de cobranças bancárias pequenas.
      </p>
    </div>
  );
}
