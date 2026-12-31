import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface Props {
  title: string;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  /** Ações à direita (botões, filtros) */
  actions?: ReactNode;
  className?: string;
}

/**
 * Cabeçalho padronizado de página/feature, no padrão de tela de Compras
 * (mesmo visual de ModuleHeader): ícone azul ao lado do título, explicação
 * em uma linha e ações à direita. Só apresentação.
 * No celular o nome da tela já está na barra do topo e na aba: aqui o título fica
 * só para leitores de tela.
 */
export function PageHeader({ title, subtitle, icon: Icon, actions, className = '' }: Props) {
  return (
    <div className={`flex min-w-0 flex-wrap items-center justify-between gap-3 ${className}`}>
      <div className="min-w-0 sm:flex-1 sm:basis-64">
        <h1 className="max-sm:sr-only flex items-center gap-2 text-2xl font-semibold text-quantum-fg">
          {Icon && <Icon aria-hidden="true" className="shrink-0 text-blue-400" size={26} />}
          <span className="min-w-0 break-words">{title}</span>
        </h1>
        {subtitle && <p className="mt-1 max-w-prose text-sm text-quantum-fgMuted lg:max-w-none">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
