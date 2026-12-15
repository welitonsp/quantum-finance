import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  /** Ações à direita (botões, filtros) */
  actions?: ReactNode;
  className?: string;
}

/** Cabeçalho padronizado de página/feature (PR 2 — design system). */
export function PageHeader({ title, subtitle, icon: Icon, actions, className = '' }: Props) {
  return (
    <div className={`flex min-w-0 flex-col gap-4 sm:flex-row sm:items-center sm:justify-between sm:flex-wrap ${className}`}>
      <div className="flex min-w-0 items-start gap-3 sm:flex-1 sm:basis-64">
        {Icon && (
          <div className="mt-0.5 grid h-11 w-11 place-items-center rounded-xl bg-quantum-accentDim text-quantum-accent shrink-0">
            <Icon aria-hidden="true" className="w-5 h-5" />
          </div>
        )}
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-quantum-fg tracking-tight break-words sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 max-w-prose text-sm leading-relaxed text-quantum-fgMuted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
