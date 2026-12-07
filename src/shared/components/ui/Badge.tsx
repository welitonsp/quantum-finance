import type { LucideIcon } from 'lucide-react';

type Variant = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'muted';

interface Props {
  label: string;
  variant?: Variant;
  icon?: LucideIcon;
  className?: string;
}

const VARIANT_CLASSES: Record<Variant, string> = {
  default: 'bg-quantum-accent/10 text-quantum-accent dark:text-quantum-accent border-quantum-accent/20',
  success: 'bg-quantum-accent/10 text-[var(--q-badge-success-fg)] border-quantum-accent/20',
  warning: 'bg-yellow-500/10 text-[var(--q-badge-warning-fg)] border-yellow-500/20',
  danger:  'bg-red-500/10 text-[var(--q-badge-danger-fg)] border-red-500/20',
  info:    'bg-blue-500/10 text-blue-800 dark:text-blue-300 border-blue-500/20',
  muted:   'bg-quantum-bgSecondary text-quantum-fgMuted border-quantum-border',
};

export function Badge({ label, variant = 'default', icon: Icon, className = '' }: Props) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {Icon && <Icon aria-hidden="true" className="w-3 h-3" />}
      {label}
    </span>
  );
}
