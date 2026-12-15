import type { LucideIcon } from 'lucide-react';

interface Props {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className = '' }: Props) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 px-4 py-10 text-center ${className}`}>
      {Icon && (
        <div className="p-4 rounded-2xl bg-quantum-accentDim">
          <Icon className="w-6 h-6 text-quantum-accent" />
        </div>
      )}
      <p className="font-semibold tracking-tight text-quantum-fg">{title}</p>
      {description && (
        <p className="text-sm leading-relaxed text-quantum-fgMuted max-w-sm">{description}</p>
      )}
      {action}
    </div>
  );
}
