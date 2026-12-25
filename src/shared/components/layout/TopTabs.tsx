import { useRef } from 'react';

export interface Tab {
  id: string;
  label: string;
}

interface Props {
  tabs: Tab[];
  activeTab: string;
  onTabChange: (id: string) => void;
}

/** No celular todas as abas ficam à vista: quatro curtas numa linha, ou três por linha quando isso economiza uma (com cinco ou mais, a coluna acompanha a palavra maior, para não partir "Movimentações"). */
export function TopTabs({ tabs, activeTab, onTabChange }: Props) {
  const threeColumns = tabs.length === 3 || tabs.length >= 5;
  const oneRow = tabs.length === 4 && tabs.every(tab => tab.label.length <= 9);
  const listRef = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Seções desta área"
      className={`mb-4 md:mb-5 grid min-w-0 ${oneRow ? 'grid-cols-4' : tabs.length >= 5 ? 'grid-cols-[repeat(3,auto)]' : threeColumns ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 rounded-xl border border-quantum-border bg-quantum-card/50 p-1.5 md:flex md:flex-wrap md:rounded-none md:border-0 md:border-b md:bg-transparent md:p-0`}
    >
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          data-tab-id={tab.id}
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => onTabChange(tab.id)}
          onKeyDown={(event) => {
            let target: Tab | undefined;
            if (event.key === 'ArrowRight') target = tabs[(index + 1) % tabs.length];
            if (event.key === 'ArrowLeft') target = tabs[(index - 1 + tabs.length) % tabs.length];
            if (event.key === 'Home') target = tabs[0];
            if (event.key === 'End') target = tabs[tabs.length - 1];
            if (!target) return;

            event.preventDefault();
            const nextId = target.id;
            onTabChange(nextId);
            const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('button');
            Array.from(buttons ?? []).find(button => button.dataset.tabId === nextId)?.focus();
          }}
          className={`min-h-11 ${tabs.length >= 5 ? '' : 'min-w-0'} break-words rounded-lg border ${oneRow ? 'px-0.5' : 'px-2'} py-1.5 text-xs font-semibold leading-tight transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent md:rounded-none md:border-0 md:border-b-2 md:px-4 md:text-sm ${
            !threeColumns && tabs.length % 2 !== 0 && index === tabs.length - 1 ? 'col-span-2' : ''
          } ${
            activeTab === tab.id
              ? 'border-quantum-accent/60 bg-quantum-accent/10 text-quantum-fg md:border-quantum-accent md:bg-transparent'
              : 'border-transparent text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
