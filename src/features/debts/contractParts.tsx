import type { Debt } from '../../hooks/useDebts';

export const day = (iso: string) => iso.split('-').reverse().join('/');
export const plural = (n: number, one = 'parcela', many = 'parcelas') => `${n} ${n === 1 ? one : many}`;

export function ContractTiles({ items }: { items: readonly (readonly [string, string])[] }) {
  return <dl aria-label="Números do contrato" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
    {items.map(([label, value]) => <div key={label} className="rounded-lg border border-quantum-border p-3">
      <dt className="text-xs text-quantum-fgMuted">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{value}</dd>
    </div>)}
  </dl>;
}

/** Só aparece quando mais de uma dívida pode ser o contrato. */
export function DebtChoice({ matches, debtId, onSelect }: { matches: readonly Debt[]; debtId: string; onSelect: (id: string) => void }) {
  if (matches.length < 2) return null;
  return <label className="block">Qual dívida é este contrato?
    <select value={debtId} onChange={e => onSelect(e.target.value)}
      className="mt-1 min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-bg px-3">
      <option value="">Escolha</option>
      {matches.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  </label>;
}
