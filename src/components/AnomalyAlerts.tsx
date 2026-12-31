// src/components/AnomalyAlerts.tsx
import { useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, TrendingUp } from 'lucide-react';
import { computeAnomalies } from '../lib/insightsEngine';
import type { Transaction } from '../shared/types/transaction';
import { formatBRL, type Centavos } from '../shared/types/money';
import { todayLocalISO } from '../shared/lib/txDate';

interface Props {
  transactions: Transaction[];
}

export default function AnomalyAlerts({ transactions }: Props) {
  const anomalies = useMemo(() => {
    const today = todayLocalISO();
    // Só o que subiu: no começo do mês toda categoria está «abaixo da média».
    return computeAnomalies({ transactions, accounts: [], today, currentMonth: today.slice(0, 7) })
      .filter(anomaly => anomaly.deltaPct > 0);
  }, [transactions]);

  if (anomalies.length === 0) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="bg-quantum-card border border-amber-500/25 rounded-xl p-4"
    >
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-amber-500/15 flex items-center justify-center border border-amber-500/25">
          <AlertTriangle className="w-5 h-5 text-amber-400" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-quantum-fg">Alertas de Anomalia</h3>
          <p className="text-xs text-quantum-fgMuted">
            {anomalies.length} categoria{anomalies.length > 1 ? 's' : ''} acima da média dos meses anteriores
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <AnimatePresence initial={false}>
          {anomalies.map((a, i) => (
            <motion.div
              key={a.category}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: i * 0.06 }}
              className="flex items-center justify-between gap-3 rounded-xl border border-red-500/20 bg-red-500/8 px-4 py-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="w-4 h-4 text-red-400 shrink-0" />
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-quantum-fg truncate">{a.category}</span>
                  <span className="block text-xs text-quantum-fgMuted">Média {formatBRL(a.avgCents)}</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold text-quantum-fg">{formatBRL(a.currentCents)}</p>
                <p className="text-xs font-semibold text-red-400">+{formatBRL((a.currentCents - a.avgCents) as Centavos)}</p>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
