import { useState, type ReactNode } from 'react';

export const field = 'mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-3 text-base tabular-nums text-quantum-fg';

export function PayTool({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <details className="min-w-0 border-t border-quantum-border px-4 text-sm [overflow-wrap:anywhere]"
    onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="min-h-11 cursor-pointer py-3 font-semibold text-quantum-accent">{title}</summary>
    {open && <div className="space-y-3 pb-4">{children}</div>}
  </details>;
}

export function Amount({ label, value, change }: { label: string; value: string; change: (v: string) => void }) {
  return <label className="block min-w-0">{label}
    <input className={field} inputMode="decimal" placeholder="0,00" value={value} onChange={e => change(e.currentTarget.value)} />
  </label>;
}
