// src/components/FinancialHealthScore.tsx
import { useRef, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ChevronDown, Download, Share2 } from 'lucide-react';
import type { FinancialMetrics } from '../hooks/useFinancialMetrics';
import type { ScoreHistoryEntry } from '../hooks/useScoreHistory';
import { computeHealthScore, computePillars, type Pillar } from '../lib/healthScore';
import { formatPercent } from '../utils/formatters';
import toast from 'react-hot-toast';

interface Props {
  metrics: FinancialMetrics | null;
  loading: boolean;
  history?: ScoreHistoryEntry[];
  /** Mês exibido (YYYY-MM): a variação compara com o último mês gravado antes dele. */
  selectedMonth: string;
  /** Meta de economia do mês: percentual desejado da renda e quanto dele já foi alcançado. */
  savingsGoal?: { percent: number; progress: number };
}

const STATUS_ORDER: Record<Pillar['status'], number> = { critical: 0, warn: 1, ok: 2, great: 3 };

/** Próximo passo: o pilar em pior situação. Sem pilar a melhorar, não inventa recomendação. */
function nextStep(pillars: Pillar[]): string {
  const worst = [...pillars].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.score - b.score)[0];
  return !worst || worst.status === 'great' ? 'Todos os itens estão em ótimo nível.' : `${worst.label}: ${worst.tip}`;
}

const STATUS_COLORS = {
  great:    { bar: 'bg-emerald-500', text: 'text-emerald-400', badge: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400' },
  ok:       { bar: 'bg-blue-500',    text: 'text-blue-400',    badge: 'bg-blue-500/10 border-blue-500/25 text-blue-400'         },
  warn:     { bar: 'bg-amber-500',   text: 'text-amber-400',   badge: 'bg-amber-500/10 border-amber-500/25 text-amber-400'      },
  critical: { bar: 'bg-red-500',     text: 'text-red-400',     badge: 'bg-red-500/10 border-red-500/25 text-red-400'           },
};

const STATUS_LABEL = { great: 'Ótimo', ok: 'Bom', warn: 'Atenção', critical: 'Crítico' };

// ─── Score history sparkline (SVG, no deps) ───────────────────────────────────

function ScoreSparkline({ history }: { history: ScoreHistoryEntry[] }) {
  if (history.length < 2) return null;

  const W = 220, H = 48, PAD = 6;
  const scores = history.map(h => h.score);
  const minVal = Math.max(0,   Math.min(...scores) - 5);
  const maxVal = Math.min(100, Math.max(...scores) + 5);
  const range  = maxVal - minVal || 1;

  const points: Array<[number, number]> = scores.map((s, i) => [
    PAD + (i / (scores.length - 1)) * (W - PAD * 2),
    H - PAD - ((s - minVal) / range) * (H - PAD * 2),
  ]);

  const path    = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const lastPt  = points[points.length - 1] ?? [PAD, H - PAD] as [number, number];
  const area    = `${path} L${lastPt[0].toFixed(1)},${(H - PAD).toFixed(1)} L${PAD},${(H - PAD).toFixed(1)} Z`;

  return (
    <div>
        <p className="text-xs font-semibold text-quantum-fgMuted mb-1">Histórico de 6 meses</p>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="overflow-visible">
          <defs>
            <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2F7A55" stopOpacity="0.3" />
              <stop offset="100%" stopColor="#2F7A55" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#scoreGrad)" />
          <path d={path} fill="none" stroke="#2F7A55" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          {points.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="2.5" fill={i === points.length - 1 ? '#2F7A55' : '#2F7A5588'} />
          ))}
          {/* Month labels */}
          {history.map((h, i) => {
            const pt    = points[i];
            if (!pt) return null;
            const label = h.month.slice(5); // MM
            return (
              <text key={i} x={pt[0]} y={H} textAnchor="middle" fontSize="7" fill="#8899AA" fontFamily="monospace">
                {label}
              </text>
            );
          })}
        </svg>
    </div>
  );
}

// ─── Shareable card export (Canvas API) ──────────────────────────────────────

function drawShareCard(score: number, status: string, pillars: Pillar[], month: string): string {
  const W = 800, H = 440;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0A0F1E');
  bg.addColorStop(1, '#0D1B2A');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Border glow
  ctx.strokeStyle = score >= 85 ? '#5FBF8F33' : score >= 60 ? '#3B82F633' : '#F59E0B33';
  ctx.lineWidth = 2;
  ctx.roundRect(1, 1, W - 2, H - 2, 24);
  ctx.stroke();

  // Score circle
  const cx = 140, cy = 200, r = 90;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.strokeStyle = '#1A2540';
  ctx.lineWidth = 12;
  ctx.stroke();

  const scoreColor = score >= 85 ? '#5FBF8F' : score >= 60 ? '#3B82F6' : score >= 35 ? '#F59E0B' : '#E8877E';
  const angle = (score / 100) * Math.PI * 2 - Math.PI / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, angle);
  ctx.strokeStyle = scoreColor;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Score number
  ctx.fillStyle = scoreColor;
  ctx.font = 'bold 52px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(String(score), cx, cy + 10);
  ctx.fillStyle = '#8899AA';
  ctx.font = '14px sans-serif';
  ctx.fillText('/ 100', cx, cy + 34);

  // Status label
  ctx.fillStyle = scoreColor;
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText(status.toUpperCase(), cx, cy + 58);

  // Title
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('Score de Saúde Financeira', 270, 80);

  ctx.fillStyle = '#8899AA';
  ctx.font = '15px monospace';
  ctx.fillText(`Quantum Finance · ${month}`, 270, 106);

  // Pillars
  const colX: [number, number] = [270, 540];
  const rowY: [number, number] = [155, 265];
  pillars.forEach((p, i) => {
    const x = colX[i % 2 as 0 | 1];
    const y = rowY[Math.floor(i / 2) as 0 | 1];
    const pc = p.score >= 22 ? '#5FBF8F' : p.score >= 15 ? '#3B82F6' : p.score >= 8 ? '#F59E0B' : '#E8877E';

    ctx.fillStyle = '#1A2540';
    ctx.beginPath();
    ctx.roundRect(x, y, 240, 90, 12);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(p.label, x + 14, y + 26);

    ctx.fillStyle = pc;
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`${p.score}`, x + 14, y + 56);
    ctx.fillStyle = '#8899AA';
    ctx.font = '12px monospace';
    ctx.fillText(`/${p.maxScore}`, x + 14 + ctx.measureText(`${p.score}`).width + 3, y + 56);

    ctx.fillStyle = pc;
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText(p.value, x + 200, y + 56);

    // Mini progress bar
    ctx.fillStyle = '#263352';
    ctx.beginPath(); ctx.roundRect(x + 14, y + 68, 212, 6, 3); ctx.fill();
    ctx.fillStyle = pc;
    ctx.beginPath(); ctx.roundRect(x + 14, y + 68, 212 * (p.score / p.maxScore), 6, 3); ctx.fill();
  });

  // Footer
  ctx.fillStyle = '#4A5568';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('quantumfinance.app', W / 2, H - 18);

  return canvas.toDataURL('image/png');
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function FinancialHealthScore({ metrics, loading, history = [], selectedMonth, savingsGoal }: Props) {
  const cardRef = useRef<HTMLElement>(null);

  const handleExport = useCallback(() => {
    if (!metrics) return;
    const pillars     = computePillars(metrics);
    const totalScore  = computeHealthScore(metrics);
    const status      = totalScore >= 85 ? 'Ótimo' : totalScore >= 60 ? 'Bom' : totalScore >= 35 ? 'Atenção' : 'Crítico';
    const now         = new Date();
    const month       = `${now.toLocaleString('pt-BR', { month: 'long' })} ${now.getFullYear()}`;
    try {
      const dataUrl = drawShareCard(totalScore, status, pillars, month);
      const a       = document.createElement('a');
      a.href        = dataUrl;
      a.download    = `score-financeiro-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}.png`;
      a.click();
      toast.success('Card exportado com sucesso!');
    } catch {
      toast.error('Erro ao gerar card. Tente novamente.');
    }
  }, [metrics]);

  if (loading || !metrics) return null;

  const pillars      = computePillars(metrics);
  const totalScore   = computeHealthScore(metrics);
  const overallStatus: Pillar['status'] = totalScore >= 85 ? 'great' : totalScore >= 60 ? 'ok' : totalScore >= 35 ? 'warn' : 'critical';
  const oc           = STATUS_COLORS[overallStatus];

  const earlier      = history.filter(entry => entry.month < selectedMonth);
  const previous     = earlier[earlier.length - 1];
  const delta        = previous ? totalScore - previous.score : null;

  return (
    <motion.section
      ref={cardRef}
      aria-labelledby="health-score-title"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="rounded-xl border border-quantum-border bg-quantum-card p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="health-score-title" className="text-xs font-semibold text-quantum-fgMuted">Score de Saúde</h3>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <span className={`font-mono text-3xl font-semibold ${oc.text}`}>{totalScore}</span>
            <span className="text-xs text-quantum-fgMuted">de 100</span>
            <span className={`text-sm font-semibold ${oc.text}`}>{STATUS_LABEL[overallStatus]}</span>
          </p>
          {delta !== null && (
            <p className="text-xs text-quantum-fgMuted">
              {delta === 0 ? 'Igual ao mês anterior' : `${Math.abs(delta)} ${Math.abs(delta) === 1 ? 'ponto' : 'pontos'} ${delta > 0 ? 'acima' : 'abaixo'} do mês anterior`}
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={handleExport}
            aria-label="Baixar o score como imagem"
            title="Baixar o score como imagem"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-quantum-border text-quantum-fgMuted transition-colors hover:text-quantum-accent"
          >
            <Download aria-hidden="true" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const text = `Meu Score de Saúde Financeira: ${totalScore}/100 (${STATUS_LABEL[overallStatus]}) via Quantum Finance`;
              void navigator.clipboard?.writeText(text).then(() => toast.success('Texto copiado para a área de transferência!'));
            }}
            aria-label="Copiar o score para compartilhar"
            title="Copiar o score para compartilhar"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-quantum-border text-quantum-fgMuted transition-colors hover:text-quantum-accent"
          >
            <Share2 aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
      </div>

      <p className="mt-3 text-sm leading-snug text-quantum-fg">{nextStep(pillars)}</p>

      <ul aria-label="Itens do score" className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2">
        {pillars.map(p => {
          const c = STATUS_COLORS[p.status];
          return (
            <li key={p.label} className="border-t border-quantum-border py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="text-sm text-quantum-fg">{p.label}</span>
                <span className="text-xs text-quantum-fgMuted">
                  <span className="font-mono text-sm font-semibold text-quantum-fg">{p.value}</span>{' '}
                  <span className={`font-semibold ${c.text}`}>{STATUS_LABEL[p.status]}</span>
                </span>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1 overflow-hidden rounded-full bg-quantum-bgSecondary">
                <div className={`h-full rounded-full ${c.bar}`} style={{ width: `${(p.score / p.maxScore) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>

      {savingsGoal && (
        <p className="border-t border-quantum-border pt-2.5 text-xs text-quantum-fgMuted">
          Meta de guardar {formatPercent(savingsGoal.percent, 0)} da renda: {formatPercent(savingsGoal.progress, 0)} alcançada neste mês.
        </p>
      )}

      <details className="group mt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-quantum-accent [&::-webkit-details-marker]:hidden">
          Entender os pontos e o histórico
          <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
        </summary>
        <dl className="space-y-3 pb-2 text-xs">
          {pillars.map(p => (
            <div key={p.label}>
              <dt className="font-semibold text-quantum-fg">{p.label}: {p.score} de {p.maxScore} pontos</dt>
              <dd className="mt-0.5 leading-snug text-quantum-fgMuted">{p.tip}</dd>
            </div>
          ))}
        </dl>
        {history.length >= 2 && <div className="mt-2 border-t border-quantum-border pt-3"><ScoreSparkline history={history} /></div>}
      </details>
    </motion.section>
  );
}
