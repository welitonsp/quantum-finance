import { AlertTriangle, ChevronRight } from 'lucide-react';
import { countLabel, groupBills, sumBills } from './bills';
import { useBills } from './useBills';

/** Aviso na tela Hoje, só quando há conta atrasada. */
export function OverdueBillsNotice({ uid, onOpen }: { uid: string; onOpen: () => void }) {
  const { late } = groupBills(useBills(uid).bills);
  if (late.length === 0) return null;
  return (
    <button type="button" onClick={onOpen}
      className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-quantum-border bg-quantum-card px-4 py-3 text-left text-sm text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
      <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--q-badge-danger-fg)]" aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="font-semibold">{late.length === 1 ? 'Conta atrasada' : 'Contas atrasadas'}:</span> {countLabel(late.length, sumBills(late))}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-quantum-fgMuted" aria-hidden="true" />
    </button>
  );
}
