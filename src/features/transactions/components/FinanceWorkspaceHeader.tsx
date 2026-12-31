import { PageHeader } from '../../../shared/components/ui/PageHeader';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function FinanceWorkspaceHeader({ icon: Icon, title, description, action }: {
  icon: LucideIcon;
  title: string;
  description: ReactNode;
  action?: ReactNode;
}) {
  return <PageHeader icon={Icon} title={title} subtitle={description} actions={action} />;
}
