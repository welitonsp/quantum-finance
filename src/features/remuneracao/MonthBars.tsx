type Point = {
  label: string;
  description: string;
  net: number | undefined;
};

type Props = {
  points: Point[];
  selected: number | null;
  select: (index: number) => void;
  previewOnFocus?: boolean;
};

/** Barras com a mesma escala em todo o período. Um traço indica ausência e zero é explícito. */
export default function MonthBars({ points, selected, select, previewOnFocus }: Props) {
  const peak = Math.max(1, ...points.map(point => Math.abs(point.net ?? 0)));
  const negative = points.some(point => (point.net ?? 0) < 0);
  const grid = points.length === 12 ? 'pay-months grid-cols-12' : points.length === 6 ? 'grid-cols-6' : 'grid-cols-3';
  return <div className={'grid ' + grid}>
    {points.map(({ label, description, net }, i) => {
      const active = selected === i;
      return <button type="button" key={label} aria-label={description} aria-pressed={active}
        onClick={() => select(i)} onFocus={previewOnFocus ? () => select(i) : undefined}
        className={'min-w-0 rounded-md px-0.5 text-xs hover:bg-quantum-accentDim focus-visible:outline focus-visible:outline-quantum-accent ' +
          (active ? 'bg-quantum-accentDim font-semibold underline underline-offset-2' : 'text-quantum-fgMuted')}>
        <span aria-hidden="true" className="relative block h-14">
          {net === undefined || net === 0
            ? <span className="absolute inset-x-0" style={{ bottom: negative ? '40%' : 0 }}>{net === undefined ? '–' : '0'}</span>
            : <span className={'absolute inset-x-0 mx-auto max-w-24 rounded-sm ' +
              (net < 0 ? 'bg-quantum-red' : active ? 'bg-quantum-accent' : 'bg-quantum-accent/50')}
              style={{ height: Math.abs(net) / peak * (negative ? 50 : 100) + '%',
                ...(net < 0 ? { top: '50%' } : { bottom: negative ? '50%' : 0 }) }} />}
        </span>
        <span aria-hidden="true" className="block py-1">{label}</span>
      </button>;
    })}
  </div>;
}
