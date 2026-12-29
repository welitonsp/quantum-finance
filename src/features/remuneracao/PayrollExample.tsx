const MONTHLY = [['Total de vencimentos', 'R$ 5.000,00'], ['Descontos', 'R$ 1.200,00'], ['Líquido', 'R$ 3.800,00']] as const;
const ANNUAL = [['Meses lidos', '12'], ['Recebido no ano', 'R$ 60.000,00'], ['Imposto retido', 'R$ 2.400,00']] as const;

/** Antes do primeiro PDF, mostra o que a tela entrega. Valores fictícios e identificados como tal. */
export default function PayrollExample({ mode }: { mode: 'monthly' | 'annual' }) {
  return (
    <figure className="min-w-0 space-y-2">
      <figcaption className="text-xs font-medium text-quantum-fgMuted">Exemplo com valores fictícios</figcaption>
      <dl className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(mode === 'monthly' ? MONTHLY : ANNUAL).map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-wrap items-baseline justify-between gap-2 rounded-xl border border-dashed border-quantum-border bg-quantum-card p-4 text-sm md:flex-col">
            <dt className="text-quantum-fgMuted">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-quantum-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}
