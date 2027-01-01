import { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, BrainCircuit } from 'lucide-react';
import { RESULT_CONFIG, getKindLabel } from './decisionHelpers';
import { commitmentScore, type CommitmentStatus } from '../../lib/commitments';
import type { VerifiedDecision } from './DecisionDiary';

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  items: VerifiedDecision[];
  loading: boolean;
  unavailable?: boolean;
  open: boolean;
  onClose: () => void;
}

type FilterTab = 'all' | 'kept' | 'open' | 'other';

const TABS: { id: FilterTab; label: string }[] = [
  { id: 'all',   label: 'Todas'        },
  { id: 'kept',  label: 'Cumpridas'    },
  { id: 'open',  label: 'Em andamento' },
  { id: 'other', label: 'Outras'       },
];

const TAB_OF: Record<CommitmentStatus, FilterTab> = {
  'cumprido': 'kept', 'andamento': 'open', 'nao-cumprido': 'other', 'alterado': 'other', 'desfeito': 'other', 'sem-prova': 'other',
};

// ─── Row ──────────────────────────────────────────────────────────────────────

function JournalRow({ item: { decision, result }, index }: { item: VerifiedDecision; index: number }) {
  const cfg = RESULT_CONFIG[result.status];
  const Icon = cfg.icon;
  const label = getKindLabel(decision.proposedAction.kind, decision.intent);

  return (
    <motion.div
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.03, duration: 0.2 }}
      className="py-3 border-t border-quantum-border/30"
    >
      <div className="flex items-start gap-3">
        <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${cfg.cls}`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <p className="text-xs font-semibold text-quantum-fg">{label}</p>
            <span className="shrink-0 rounded-full border border-quantum-border px-2 py-0.5 text-xs font-semibold text-quantum-fg">{cfg.label}</span>
          </div>
          <p className="text-xs text-quantum-fgMuted truncate">{decision.question || decision.intent}</p>
          <p className="mt-0.5 text-xs text-quantum-fg">{result.text}</p>
        </div>
        <span className="text-xs text-quantum-fgMuted font-mono shrink-0">
          {decision.createdAt?.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' }) ?? '—'}
        </span>
      </div>
    </motion.div>
  );
}

// ─── Panel ────────────────────────────────────────────────────────────────────

function JournalPanel({ items, loading, unavailable = false, onClose }: Omit<Props, 'open'>) {
  const [filter, setFilter] = useState<FilterTab>('all');

  const containerRef   = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRef     = useRef<Element | null>(null);

  useEffect(() => {
    triggerRef.current = document.activeElement;
    const id = setTimeout(() => closeButtonRef.current?.focus(), 0);
    return () => {
      clearTimeout(id);
      (triggerRef.current as HTMLElement | null)?.focus();
    };
  }, []);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Tab' && containerRef.current) {
      const focusable = Array.from(
        containerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute('disabled') && !el.closest('[aria-hidden="true"]'));
      const first = focusable[0];
      const last  = focusable[focusable.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last?.focus(); }
      } else {
        if (document.activeElement === last)  { e.preventDefault(); first?.focus(); }
      }
    }
  }, [onClose]);

  const filtered = useMemo(
    () => filter === 'all' ? items : items.filter(({ result }) => TAB_OF[result.status] === filter),
    [items, filter],
  );
  const score = commitmentScore(items.map(i => i.result));
  const open = items.filter(i => i.result.status === 'andamento').length;

  return (
    // Focus-trap (Tab/Escape) do modal — keydown em role="dialog" é o padrão
    // WAI-ARIA de diálogo; falso-positivo do jsx-a11y neste caso legítimo.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex items-stretch justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Diário de Decisões do Copiloto"
      onKeyDown={handleKeyDown}
    >
      {/* Backdrop */}
      <motion.div
        key="journal-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Painel lateral */}
      <motion.aside
        key="journal-panel"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 300 }}
        className="relative z-10 flex flex-col w-full max-w-md h-full bg-quantum-bg border-l border-quantum-border shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-quantum-border shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-quantum-accent/10 flex items-center justify-center">
              <BrainCircuit className="w-4 h-4 text-quantum-accent" />
            </div>
            <div>
              <p className="text-xs text-quantum-accent font-semibold">Ações da IA</p>
              <h2 className="text-sm font-semibold text-quantum-fg">Diário de Decisões</h2>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            onClick={onClose}
            className="p-2 text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary rounded-lg transition-colors"
            aria-label="Fechar diário"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Stats */}
        <div className="px-5 py-4 border-b border-quantum-border shrink-0">
          <dl className="grid grid-cols-3 gap-2 text-center">
            {([['Ações', items.length], ['Cumpridas', loading || unavailable ? '—' : score.kept], ['Em andamento', loading || unavailable ? '—' : open]] as const).map(([label, value]) => (
              <div key={label} className="flex flex-col-reverse rounded-xl border border-quantum-border bg-quantum-bgSecondary p-3">
                <dt className="mt-0.5 text-xs text-quantum-fgMuted">{label}</dt>
                <dd className="text-2xl font-semibold text-quantum-fg">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2.5 text-xs text-quantum-fgMuted">{unavailable ? 'Não foi possível conferir todos os resultados.' : 'O resultado é conferido agora, com os seus lançamentos de hoje.'}</p>
        </div>

        {/* Filtros */}
        <div className="px-5 py-3 border-b border-quantum-border shrink-0">
          <div className="flex items-center gap-1.5">
            {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`flex-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${
                  filter === tab.id
                    ? 'bg-quantum-accent/10 border-quantum-accent/40 text-quantum-accent'
                    : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Corpo */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-5">
          {loading && (
            <div role="status" className="flex flex-col items-center justify-center py-16 gap-3 text-quantum-fgMuted">
              <div className="w-6 h-6 border-2 border-quantum-accent/30 border-t-quantum-accent rounded-full animate-spin" />
              <span className="text-xs">Carregando diário...</span>
            </div>
          )}

          {!loading && filtered.length > 0 && (
            <AnimatePresence initial={false}>
              {filtered.map((item, i) => (
                <JournalRow key={item.decision.id} item={item} index={i} />
              ))}
            </AnimatePresence>
          )}

          {!loading && filtered.length === 0 && (
            <div className="flex flex-col items-center gap-3 py-16 text-center">
              <BrainCircuit className="w-10 h-10 text-quantum-fgMuted/40" />
              <p className="text-sm font-semibold text-quantum-fgMuted">
                {filter === 'all' ? 'Nenhuma decisão ainda' : 'Nenhuma nesta categoria'}
              </p>
              <p className="text-xs text-quantum-fgMuted/70 max-w-[280px]">
                {filter === 'all'
                  ? 'Quando você confirmar uma ação do Copiloto, ela aparecerá aqui com o resultado conferido.'
                  : 'Mude o filtro para ver outras decisões.'}
              </p>
            </div>
          )}
        </div>
      </motion.aside>
    </div>
  );
}

// ─── Componente exportado (com portal) ────────────────────────────────────────

export default function AIJournalDrawer(props: Props) {
  const { items, loading, unavailable = false, open, onClose } = props;
  return createPortal(
    <AnimatePresence>
      {open && (
        <JournalPanel
          items={items}
          loading={loading}
          unavailable={unavailable}
          onClose={onClose}
        />
      )}
    </AnimatePresence>,
    document.body
  );
}
