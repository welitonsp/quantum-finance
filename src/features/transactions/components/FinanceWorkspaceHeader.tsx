import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function FinanceWorkspaceHeader({ icon: Icon, title, description, action }: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="flex min-w-0 flex-col gap-4 rounded-3xl border border-quantum-border bg-gradient-to-br from-quantum-accent/10 to-quantum-card p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="flex min-w-0 items-start gap-3">
        <Icon aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-quantum-fg" />
        <div className="min-w-0">
          <h1 className="break-words text-xl font-black tracking-tight text-quantum-fg sm:text-2xl">{title}</h1>
          <p className="mt-1 text-sm leading-relaxed text-quantum-fgMuted">{description}</p>
        </div>
      </div>
      {action && <div className="min-w-0 shrink-0">{action}</div>}
    </header>
  );
}
