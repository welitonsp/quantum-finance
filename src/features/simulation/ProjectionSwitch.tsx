const OPTIONS = [
  { page: 'gemelo', label: 'Com seus compromissos', hint: 'Usa despesas fixas, dívidas e faturas cadastradas' },
  { page: 'simulation', label: 'Só com o histórico', hint: 'Usa apenas as médias dos meses encerrados' },
] as const;

/** As duas projeções respondem à mesma pergunta com bases diferentes: ficam juntas, com a base à escolha. */
export function ProjectionSwitch({ page, onChange }: { page: string; onChange: (page: string) => void }) {
  return (
    <div role="group" aria-label="Base da projeção" className="mx-auto mb-2 grid max-w-xl grid-cols-2 gap-1.5 rounded-xl border border-quantum-border bg-quantum-card p-1.5">
      {OPTIONS.map(option => (
        <button
          key={option.page}
          type="button"
          aria-pressed={page === option.page}
          title={option.hint}
          onClick={() => onChange(option.page)}
          className={`min-h-11 rounded-lg px-2 text-sm font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
            page === option.page ? 'bg-quantum-accentDim text-quantum-accent' : 'text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
