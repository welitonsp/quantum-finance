import { useLayoutEffect, useRef, type ReactNode } from 'react';

interface Props {
  /** Navigation Rail / Sidebar (slot lateral) */
  sidebar: ReactNode;
  /** Topbar global (slot superior) */
  header: ReactNode;
  /** Conteúdo da página (o switch `currentPage`) */
  children: ReactNode;
  /** Identidade da página, para não herdar a rolagem da tela anterior. */
  pageKey?: string;
  /** Slot opcional para navegação inferior no mobile (PR 6) */
  bottomNav?: ReactNode;
}

/**
 * AppShell — casca de navegação do app (PR 3 — UI/UX premium).
 *
 * Encapsula APENAS o wrapper estrutural (rail + topbar + área de conteúdo rolável),
 * preservando 100% do comportamento atual. Não introduz roteamento próprio: o
 * conteúdo continua sendo decidido pelo switch `currentPage`/`NavigationContext`
 * e é passado como `children`. Fundação para o MobileBottomNav (PR 6) via `bottomNav`.
 *
 * No celular, a barra inferior ocupa sua própria linha e não cobre a área rolável.
 * Em tela muito baixa (zoom de 400%), topo, conteúdo e barra rolam juntos.
 */
export function AppShell({ sidebar, header, children, bottomNav, pageKey }: Props) {
  const main = useRef<HTMLElement>(null);
  const column = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
    if (column.current) column.current.scrollTop = 0;
  }, [pageKey]);

  return (
    <div className="relative z-10 flex w-full h-full pointer-events-none">
      {/* Primeiro Tab da página. Botão, não link: o endereço (#/tela) é da navegação. */}
      <button
        type="button"
        onClick={() => main.current?.focus()}
        className="sr-only pointer-events-auto focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[60] focus:rounded-xl focus:bg-quantum-card focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-quantum-fg focus:outline focus:outline-2 focus:outline-quantum-accent"
      >
        Pular para o conteúdo
      </button>
      <div className="pointer-events-auto">{sidebar}</div>

      <div ref={column} className="flex-1 min-w-0 flex flex-col w-full overflow-hidden short:overflow-y-auto pointer-events-auto bg-quantum-bg">
        {header}

        <main ref={main} tabIndex={-1} className="focus:outline-none quantum-shell-content min-h-0 flex-1 overflow-y-auto overscroll-y-contain short:flex-none short:overflow-visible p-4 md:p-6 xl:p-8 2xl:px-10">
          {children}
        </main>

        {bottomNav}
      </div>
    </div>
  );
}
