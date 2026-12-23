const MONTHLY = [['Total de vencimentos', 'R$ 5.000,00'], ['Descontos', 'R$ 1.200,00'], ['Líquido', 'R$ 3.800,00']] as const;
const ANNUAL = [['Meses lidos', '12'], ['Recebido no ano', 'R$ 60.000,00'], ['Imposto retido', 'R$ 2.400,00']] as const;

/** Antes do primeiro PDF, mostra o que a tela entrega. Valores fictícios e identificados como tal. */
export default function PayrollExample({ mode }: { mode: 'monthly' | 'annual' }) {
  return (
    <figure className="mx-auto w-full max-w-md rounded-xl border border-dashed border-quantum-border p-4">
      <figcaption className="text-xs font-medium text-quantum-fgMuted">Exemplo com valores fictícios</figcaption>
      <dl className="mt-2 divide-y divide-quantum-border">
        {(mode === 'monthly' ? MONTHLY : ANNUAL).map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2 text-sm">
            <dt className="text-quantum-fgMuted">{label}</dt>
            <dd className="font-semibold tabular-nums text-quantum-fg">{value}</dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}
