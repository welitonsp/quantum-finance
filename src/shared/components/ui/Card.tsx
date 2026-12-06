interface Props {
  children: React.ReactNode;
  className?: string;
  /** Adiciona borda luminosa de destaque */
  glow?: boolean;
  onClick?: () => void;
}

export function Card({ children, className = '', glow = false, onClick }: Props) {
  const base = 'bg-quantum-card rounded-2xl border border-quantum-border p-4';
  const glowClass = glow ? 'shadow-[0_0_20px_rgba(0,230,138,0.07)]' : '';
  const interactiveClass = onClick ? 'cursor-pointer hover:border-quantum-accent/30 hover:bg-quantum-cardHover transition-colors' : '';

  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!e.repeat) onClick();
          }
        }}
        className={`${base} ${glowClass} ${interactiveClass} ${className}`}
      >
        {children}
      </div>
    );
  }

  return (
    <div className={`${base} ${glowClass} ${className}`}>
      {children}
    </div>
  );
}
