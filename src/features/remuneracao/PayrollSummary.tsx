import { ArrowDownRight, ArrowUpRight, Wallet } from 'lucide-react';
import './payrollSummary.css';

type Props = {
  net: string;
  gross: string;
  discounts: string;
  percentage?: string;
  partial?: boolean;
};

/** Recebe os valores já formatados pela folha, inclusive quando estão ocultos. */
export default function PayrollSummary({ net, gross, discounts, percentage, partial }: Props) {
  const annual = percentage !== undefined;
  return <div className="payroll-summary min-w-0">
    <dl className="grid gap-3 text-sm font-medium">
      <div className="relative isolate overflow-hidden rounded-2xl bg-[#103f33] text-white">
        <svg aria-hidden="true" viewBox="0 0 200 180" className="pointer-events-none absolute right-0 top-0 -z-10 h-full max-w-full text-[#78d9ac]/20" fill="none" stroke="currentColor">
          {[36, 49, 62, 75, 88, 101, 114, 127, 140, 153].map(r => <circle key={r} cx="186" cy="16" r={r} />)}
        </svg>
        <dt className="text-[#d0e8dc]"><Wallet size={18} aria-hidden="true" />
          {annual ? 'Líquido na ficha' : 'Líquido'}
          {partial && <span className="rounded-full bg-white/10 px-2 py-1 text-xs">Parcial</span>}
        </dt>
        <dd className="text-3xl tracking-tight text-[#b2f6d3] lg:text-4xl">{net}</dd>
      </div>
      <div className="rounded-2xl border border-quantum-border bg-quantum-card">
        <dt className="text-quantum-fgMuted"><ArrowUpRight size={18} className="text-quantum-accent" aria-hidden="true" />
          {annual ? 'Bruto na ficha' : 'Bruto'}
        </dt>
        <dd className="text-quantum-fg">{gross}</dd>
      </div>
      <div className="rounded-2xl border border-quantum-border bg-quantum-card">
        <dt className="text-quantum-fgMuted"><ArrowDownRight size={18} className="text-quantum-red" aria-hidden="true" />
          {annual ? 'Descontos em folha' : 'Descontos'}
        </dt>
        <dd className="text-quantum-red">{discounts}</dd>
        {annual && <>
          <dt className="mt-2 text-xs text-quantum-fgMuted">Percentual descontado</dt>
          <dd className="text-sm text-quantum-fg">{percentage}</dd>
        </>}
      </div>
    </dl>
  </div>;
}
