import { useState, useEffect, memo } from 'react';

interface Props {
  score: number;
  color: 'emerald' | 'amber' | 'red' | string;
}

export const HealthGauge = memo(({ score, color }: Props) => {
  const [animatedFill, setAnimatedFill] = useState(0);
  const r = 46, circ = 2 * Math.PI * r, arc = circ * 0.72;
  const fill = (Math.max(0, animatedFill) / 100) * arc;
  const C = ({ emerald: 'var(--q-success)', amber: 'var(--q-warning)', red: 'var(--q-danger)' } as Record<string, string>)[color] || 'var(--q-success)';
  const lbl = color === 'red' ? 'Crítico' : color === 'amber' ? 'Atenção' : score >= 80 ? 'Excelente' : 'Saudável';

  useEffect(() => {
    const t = setTimeout(() => setAnimatedFill(score), 200);
    return () => clearTimeout(t);
  }, [score]);

  return (
    <div className="relative w-32 h-32 flex-shrink-0">
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-[230deg]">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(var(--q-border-rgb))" strokeWidth="7"
          strokeDasharray={`${arc} ${circ - arc}`} strokeLinecap="round" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={C} strokeWidth="7"
          strokeDasharray={`${fill} ${circ - fill}`} strokeLinecap="round"
          style={{ transition: 'stroke-dasharray 1.6s cubic-bezier(0.4,0,0.2,1)' }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
        <span className="font-mono text-3xl font-semibold text-quantum-fg leading-none">{score}</span>
        <span className="text-[11px] font-semibold" style={{ color: C }}>{lbl}</span>
      </div>
    </div>
  );
});
