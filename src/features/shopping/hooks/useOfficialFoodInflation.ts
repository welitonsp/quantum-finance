// Busca o IPCA de alimentação no domicílio só quando existe inflação da cesta
// para comparar. Sem cesta, nenhuma chamada sai para o IBGE.
import { useEffect, useState } from 'react';
import { fetchOfficialFoodInflation, type OfficialMonth } from '../lib/officialFoodInflation';

export function useOfficialFoodInflation(enabled: boolean): OfficialMonth[] | null {
  const [months, setMonths] = useState<OfficialMonth[] | null>(null);

  useEffect(() => {
    if (!enabled || months) return;
    let cancelled = false;
    void fetchOfficialFoodInflation().then((result) => {
      if (!cancelled && result) setMonths(result);
    });
    return () => { cancelled = true; };
  }, [enabled, months]);

  return enabled ? months : null;
}
