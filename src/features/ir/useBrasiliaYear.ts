import { useEffect, useState } from 'react';

const brasiliaYear = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'America/Sao_Paulo' });

export function useBrasiliaYear(asOf?: Date) {
  const [year, setYear] = useState(() => Number(brasiliaYear.format(new Date())));
  useEffect(() => {
    if (asOf) return;
    const refresh = () => setYear(Number(brasiliaYear.format(new Date())));
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [asOf]);
  return asOf ? Number(brasiliaYear.format(asOf)) : year;
}

