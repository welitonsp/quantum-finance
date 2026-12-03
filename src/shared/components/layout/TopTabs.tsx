import { useEffect, useRef } from 'react';

export interface Tab {
  /** id de página (`currentPage`/NavigationContext) ou identificador de aba */
  id: string;
  label: string;
}

interface Props {
  tabs: Tab[];
  activeTab: string;
  onTabChange: (id: string) => void;
}

/**
 * Primitivo de abas de topo para páginas-mãe (consolidação de navegação, F-12).
 * Agrupa features irmãs numa única área de conteúdo sem que nenhuma feature
 * morra — o `activeTab` continua sendo o valor de `currentPage`. Sem border-box,
 * fundo transparente; underline `quantum-accent` na aba ativa. Teclado: Arrow
 * Left/Right navega entre abas (`role="tablist"`/`role="tab"`/`aria-selected`).
 */
export function TopTabs({ tabs, activeTab, onTabChange }: Props) {
  const listRef = useRef<HTMLDivElement>(null);

  // No celular as abas rolam na horizontal: leva a ativa para a área visível
  // (antes os rótulos quebravam em 2 linhas e a última aba saía cortada).
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeTab]);

  const go = (id: string) => {
    onTabChange(id);
    // Teclado: o foco acompanha a aba escolhida (padrão WAI-ARIA de abas).
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(id)}"]`)?.focus());
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      className="flex gap-1 mb-6 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden shadow-[inset_0_-1px_0_0_rgb(var(--q-border-rgb))]"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          data-tab-id={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => onTabChange(tab.id)}
          onKeyDown={(e) => {
            const idx = tabs.findIndex((t) => t.id === tab.id);
            if (e.key === 'ArrowRight') {
              const next = tabs[(idx + 1) % tabs.length];
              if (next) go(next.id);
            }
            if (e.key === 'ArrowLeft') {
              const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
              if (prev) go(prev.id);
            }
          }}
          className={`shrink-0 whitespace-nowrap px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === tab.id
              ? 'border-quantum-accent text-quantum-fg'
              : 'border-transparent text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
