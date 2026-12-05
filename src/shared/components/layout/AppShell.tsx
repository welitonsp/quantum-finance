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
 */
export function AppShell({ sidebar, header, children, bottomNav, pageKey }: Props) {
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [pageKey]);

  return (
    <div className="relative z-10 flex w-full h-full pointer-events-none">
      <div className="pointer-events-auto">{sidebar}</div>

      <div className="flex-1 min-w-0 flex flex-col w-full overflow-hidden pointer-events-auto bg-quantum-bg/80 backdrop-blur-sm">
        {header}

        <main ref={main} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain custom-scrollbar p-4 md:p-6 lg:p-12">
          {children}
        </main>

        {bottomNav}
      </div>
    </div>
  );
}
