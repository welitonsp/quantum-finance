import { AlertTriangle, CheckCircle2, CircleHelp, Clock as ClockIcon, PencilLine, Trash2 } from 'lucide-react';
import type { ComponentType } from 'react';
import type { CommitmentStatus } from '../../lib/commitments';

export const KIND_LABELS: Record<string, string> = {
  register_purchase:     'Compra registrada',
  register_income:       'Renda registrada',
  contribute_to_goal:    'Valor guardado na meta',
  register_debt_payment: 'Pagamento de dívida',
  create_budget:         'Orçamento criado',
  register_transfer:     'Transferência',
};

export interface OutcomeCfg {
  icon: ComponentType<{ className?: string }>;
  cls: string;
  label: string;
}

/** Resultado conferido nos dados de hoje (`src/lib/commitments.ts`). */
export const RESULT_CONFIG: Record<CommitmentStatus, OutcomeCfg> = {
  'cumprido':     { icon: CheckCircle2,  cls: 'text-emerald-400',     label: 'Cumprido'      },
  'andamento':    { icon: ClockIcon,     cls: 'text-blue-400',        label: 'Em andamento'  },
  'nao-cumprido': { icon: AlertTriangle, cls: 'text-amber-400',       label: 'Não cumprido'  },
  'alterado':     { icon: PencilLine,    cls: 'text-quantum-fgMuted', label: 'Alterado depois' },
  'desfeito':     { icon: Trash2,        cls: 'text-quantum-fgMuted', label: 'Desfeito'      },
  'sem-prova':    { icon: CircleHelp,    cls: 'text-quantum-fgMuted', label: 'Sem como conferir' },
};

export function getKindLabel(kind: string, intent: string): string {
  return KIND_LABELS[kind] ?? (kind || intent);
}
