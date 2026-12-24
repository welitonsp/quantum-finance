import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

/**
 * Padrão de tela do módulo Compras, reaproveitado pelos outros módulos.
 * Só apresentação: nenhum componente daqui calcula, grava ou lê dados.
 *
 * Estrutura: ModulePage > ModuleHeader > SummaryTiles > ModuleSection(s) / ModuleEmpty.
 */

/** Botão principal: o mesmo verde em todas as telas. */
export const modulePrimaryButton =
  'inline-flex items-center justify-center gap-2 btn-quantum-primary disabled:opacity-50 disabled:cursor-not-allowed';

/** Botão secundário: contorno neutro, para não disputar com o principal. */
export const moduleSecondaryButton =
  'inline-flex items-center justify-center gap-2 btn-quantum-secondary disabled:opacity-50 disabled:cursor-not-allowed';

/** Classe do cartão base (fundo, borda e cantos de Compras). */
export const moduleCard = 'bg-quantum-card border border-quantum-border rounded-xl';

interface ModulePageProps {
  children: ReactNode;
  className?: string;
}

/** A tela ocupa toda a largura disponível, em qualquer aparelho. */
export function ModulePage({ children, className = '' }: ModulePageProps) {
  return <div className={`min-w-0 space-y-6 ${className}`}>{children}</div>;
}

/**
 * Duas colunas independentes a partir de 1024 px; no celular, uma embaixo da outra.
 * Cada filho deve ser um `ModuleColumn`. Coluna sem cartão some e a outra ocupa a largura toda.
 */
export function ModuleColumns({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-4 lg:flex-row">{children}</div>;
}

/** Os cartões crescem para as duas colunas terminarem na mesma altura. */
export function ModuleColumn({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-4 empty:hidden lg:flex-1 lg:basis-0 [&>*]:grow">{children}</div>;
}

interface ModuleHeaderProps {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  /** Cor do ícone (Compras usa azul). */
  iconClassName?: string;
  /** Botões à direita. */
  actions?: ReactNode;
}

export function ModuleHeader({ title, subtitle, icon: Icon, iconClassName = 'text-blue-400', actions }: ModuleHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="max-sm:sr-only text-2xl font-semibold text-quantum-fg flex items-center gap-2">
          {Icon && <Icon aria-hidden="true" className={`${iconClassName} shrink-0`} size={26} />}
          <span className="min-w-0 break-words">{title}</span>
        </h1>
        {subtitle && <p className="text-quantum-fgMuted text-sm mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

interface SummaryTilesProps {
  children: ReactNode;
  testId?: string;
  /** Quantidade de blocos por linha em telas largas (no celular ficam 2). */
  columns?: 2 | 3 | 4;
}

const SM_COLS: Record<2 | 3 | 4, string> = {
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
};

export function SummaryTiles({ children, testId, columns = 3 }: SummaryTilesProps) {
  return (
    <div className={`grid grid-cols-2 ${SM_COLS[columns]} gap-4`} data-testid={testId}>
      {children}
    </div>
  );
}

export type TileTone = 'default' | 'blue' | 'green' | 'red' | 'amber';

const TONE_CLASS: Record<TileTone, string> = {
  default: 'text-quantum-fg',
  blue: 'text-blue-400',
  green: 'text-green-400',
  red: 'text-red-400',
  amber: 'text-amber-400',
};

interface SummaryTileProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: TileTone;
  /** Valores em dinheiro usam fonte monoespaçada, como em Compras. */
  mono?: boolean;
  /** Ocupa a linha inteira no celular (bloco ímpar no fim). */
  wideOnMobile?: boolean;
}

export function SummaryTile({ label, value, hint, tone = 'default', mono = false, wideOnMobile = false }: SummaryTileProps) {
  return (
    <div className={`${moduleCard} p-4 min-w-0 ${wideOnMobile ? 'col-span-2 sm:col-span-1' : ''}`}>
      <p className="text-xs text-quantum-fgMuted">{label}</p>
      <p className={`text-[clamp(1.05rem,4.9vw,1.5rem)] sm:text-xl lg:text-2xl font-semibold mt-1 tracking-tight break-words ${TONE_CLASS[tone]} ${mono ? 'font-mono' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-quantum-fgMuted mt-1">{hint}</p>}
    </div>
  );
}

interface ModuleSectionProps {
  title?: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  iconClassName?: string;
  /** Botões ou selos à direita do título. */
  actions?: ReactNode;
  children?: ReactNode;
  testId?: string;
  className?: string;
}

/** Cartão de seção: título curto, explicação em uma linha e conteúdo. */
export function ModuleSection({
  title, description, icon: Icon, iconClassName = 'text-blue-400', actions, children, testId, className = '',
}: ModuleSectionProps) {
  const hasHead = title !== undefined || description !== undefined || actions !== undefined;
  return (
    <section className={`${moduleCard} p-4 space-y-3 ${className}`} data-testid={testId}>
      {hasHead && (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title !== undefined && (
              <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
                {Icon && <Icon aria-hidden="true" className={`w-4 h-4 shrink-0 ${iconClassName}`} />}
                {title}
              </h2>
            )}
            {description !== undefined && <p className="text-xs text-quantum-fgMuted">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/** Título pequeno que separa grupos de cartões (ex.: "Dívidas ativas"). */
export function ModuleGroupTitle({ children, icon: Icon, iconClassName = 'text-quantum-fgMuted' }: {
  children: ReactNode; icon?: LucideIcon; iconClassName?: string;
}) {
  return (
    <h2 className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
      {Icon && <Icon aria-hidden="true" className={`w-4 h-4 shrink-0 ${iconClassName}`} />}
      {children}
    </h2>
  );
}

interface ModuleEmptyProps {
  icon?: LucideIcon;
  message: string;
  /** Explicação opcional abaixo da frase principal. */
  hint?: string;
  action?: ReactNode;
}

/** Estado vazio de Compras: ícone grande apagado, frase e um botão. */
export function ModuleEmpty({ icon: Icon, message, hint, action }: ModuleEmptyProps) {
  return (
    <div className="text-center py-16 space-y-3">
      {Icon && <Icon aria-hidden="true" size={40} className="text-quantum-border mx-auto" />}
      <p className="text-quantum-fgMuted">{message}</p>
      {hint && <p className="text-sm text-quantum-fgMuted">{hint}</p>}
      {action}
    </div>
  );
}

/** Botão de contorno do estado vazio ("Criar primeira lista"). */
export const moduleEmptyButton =
  'inline-flex items-center gap-2 btn-quantum-secondary';

/** Carregando, no mesmo giro azul de Compras. */
export function ModuleLoading({ label = 'Carregando...' }: { label?: string }) {
  return (
    <div className="flex justify-center py-12" role="status" aria-label={label}>
      <div className="w-6 h-6 rounded-full border-2 border-blue-500/30 border-t-blue-500 animate-spin" />
    </div>
  );
}
