import { DATA_BACKEND } from '../shared/config/backend';
import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';

interface NavigationContextValue {
  currentPage:    string;
  setCurrentPage: (page: string) => void;
  currentMonth:   number;
  setCurrentMonth: (m: number | ((prev: number) => number)) => void;
  currentYear:    number;
  setCurrentYear: (y: number | ((prev: number) => number)) => void;
  activeModule:   string;
  setActiveModule: (m: string) => void;
  handlePrevMonth: () => void;
  handleNextMonth: () => void;
}

const HOME = 'dashboard';

/** Telas que podem ser abertas pelo endereço (`#/accounts`). Qualquer outra cai em Hoje. */
const ADDRESSABLE_PAGES = new Set([
  HOME, 'hoje-metas', 'hoje-saude', 'hoje-projecoes', 'history', 'accounts', 'cards', 'recurring', 'contas-a-pagar', 'copilot', 'quantum', 'anti-tarifa',
  'reports', 'timeline', 'calendar', 'remuneracao', 'remuneracao-anual', 'ir',
  'planning', 'debts', 'gemelo', 'simulation', 'purchase-simulator',
  'cofre', 'cofre-ia', 'cofre-privacidade', 'shared-finance', 'shopping', 'patrimonio', ...(DATA_BACKEND === 'supabase' ? ['investimentos'] : []),
]);

/** Despesas Fixas virou parte de Contas a pagar: atalhos e endereços antigos continuam valendo. */
function currentName(page: string): string {
  if (page !== 'recurring' && page !== 'contas-a-pagar') return page;
  return DATA_BACKEND === 'supabase' ? 'contas-a-pagar' : 'recurring';
}

/** Só o formato `#/tela` é nosso (com `?convite=` nos grupos): `#access_token=...` e afins são do login e ficam intactos. */
function pageFromAddress(): string {
  const page = /^#\/([a-z-]+)(?:\?.*)?$/.exec(window.location.hash)?.[1];
  return page && ADDRESSABLE_PAGES.has(page) ? currentName(page) : HOME;
}

function addressFor(page: string): string {
  const base = window.location.pathname + window.location.search;
  return page === HOME ? base : `${base}#/${page}`;
}

const NavigationContext = createContext<NavigationContextValue | undefined>(undefined);

export const useOptionalNavigation = () => useContext(NavigationContext);

export const useNavigation = (): NavigationContextValue => {
  const context = useContext(NavigationContext);
  if (!context) throw new Error('useNavigation deve ser usado dentro de um NavigationProvider');
  return context;
};

export const NavigationProvider = ({ children }: { children: ReactNode }) => {
  const [currentPage,  setPage]         = useState(pageFromAddress);
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth() + 1);
  const [currentYear,  setCurrentYear]  = useState(new Date().getFullYear());
  const [activeModule, setActiveModule] = useState('geral');

  // Cada tela entra no histórico do navegador: voltar retorna à tela anterior em
  // vez de sair do app, e recarregar mantém a tela. O endereço leva só o nome dela.
  const setCurrentPage = useCallback((target: string) => {
    const page = currentName(target);
    if (page !== pageFromAddress()) window.history.pushState(null, '', addressFor(page));
    setPage(page);
  }, []);

  useEffect(() => {
    const syncFromAddress = () => setPage(pageFromAddress());
    window.addEventListener('popstate', syncFromAddress);
    return () => {
      window.removeEventListener('popstate', syncFromAddress);
      // Fim da sessão: a próxima pessoa a entrar neste aparelho começa em Hoje.
      if (pageFromAddress() !== HOME) window.history.replaceState(null, '', addressFor(HOME));
    };
  }, []);

  const handlePrevMonth = useCallback(() => {
    if (currentMonth === 1) { setCurrentMonth(12); setCurrentYear(y => y - 1); }
    else                    { setCurrentMonth(m => m - 1); }
  }, [currentMonth]);

  const handleNextMonth = useCallback(() => {
    if (currentMonth === 12) { setCurrentMonth(1); setCurrentYear(y => y + 1); }
    else                     { setCurrentMonth(m => m + 1); }
  }, [currentMonth]);

  const value: NavigationContextValue = {
    currentPage, setCurrentPage,
    currentMonth, setCurrentMonth,
    currentYear,  setCurrentYear,
    activeModule, setActiveModule,
    handlePrevMonth, handleNextMonth,
  };

  return (
    <NavigationContext.Provider value={value}>
      {children}
    </NavigationContext.Provider>
  );
};
