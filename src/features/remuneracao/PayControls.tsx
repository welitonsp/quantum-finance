import type { ReactNode } from 'react';

export const field = 'mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-3 text-base tabular-nums text-quantum-fg';

export function PayTool({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0 space-y-3 rounded-2xl border border-quantum-border bg-quantum-card p-4 text-sm [overflow-wrap:anywhere]">
    <h4 className="text-base font-semibold">{title}</h4>
    {children}
  </section>;
}

export function Amount({ label, value, change }: { label: string; value: string; change: (v: string) => void }) {
  return <label className="block min-w-0">{label}
    <input className={field} inputMode="decimal" placeholder="0,00" value={value} onChange={e => change(e.currentTarget.value)} />
  </label>;
}
