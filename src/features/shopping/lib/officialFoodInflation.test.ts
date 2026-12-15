import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compareWithOfficial,
  fetchOfficialFoodInflation,
  formatMonthBr,
  IBGE_FOOD_IPCA_URL,
  parseSidraMonthly,
  type OfficialMonth,
} from './officialFoodInflation';
import type { BasketInflation } from './basketInflation';
import type { Centavos } from '../../../shared/types/money';

const header = {
  NC: 'Nível Territorial (Código)', V: 'Valor', D3C: 'Mês (Código)', D3N: 'Mês', D4C: 'Geral, grupo, subgrupo, item e subitem (Código)',
};
const row = (code: string, v: string) => ({ NC: '1', V: v, D3C: code, D3N: code, D4C: '7171' });

type Item = { from: string; to: string; fromCents: number; toCents: number };
const basket = (items: Item[]): BasketInflation => {
  const changes = items.map((it, i) => ({
    productKey: `p${i}`, displayName: `p${i}`, store: 'Loja A',
    fromCents: it.fromCents as Centavos, toCents: it.toCents as Centavos,
    fromDate: it.from, toDate: it.to, bps: 0,
  }));
  const first = items.reduce((a, it) => a + it.fromCents, 0);
  const last = items.reduce((a, it) => a + it.toCents, 0);
  return {
    bps: Math.round(((last - first) / first) * 10000),
    firstTotalCents: first as Centavos, lastTotalCents: last as Centavos, products: items.length,
    from: items.map((i) => i.from).sort()[0]!, to: items.map((i) => i.to).sort().reverse()[0]!,
    topRises: [], items: changes,
  };
};

describe('parseSidraMonthly', () => {
  it('lê a série mensal em pontos-base, ignorando cabeçalho e valores vazios', () => {
    const json = [header, row('202608', '-0.61'), row('202609', '0.96'), row('202610', '1.31'), row('202611', '...'), row('202612', '-')];
    expect(parseSidraMonthly(json)).toEqual([
      { month: '2026-08', bps: -61 },
      { month: '2026-09', bps: 96 },
      { month: '2026-10', bps: 131 },
    ]);
  });

  it('recusa respostas fora do formato', () => {
    expect(parseSidraMonthly(null)).toBeNull();
    expect(parseSidraMonthly({ erro: 'x' })).toBeNull();
    expect(parseSidraMonthly([header])).toBeNull();
    expect(parseSidraMonthly([{ V: 'Valor' }, { V: '1.0', D3C: '202601' }])).toBeNull();
    expect(parseSidraMonthly([header, row('202613', '1.0'), row('abc', '1.0'), row('202601', '1e3')])).toBeNull();
  });
});

describe('compareWithOfficial', () => {
  const official: OfficialMonth[] = [
    { month: '2026-08', bps: -61 },
    { month: '2026-09', bps: 96 },
    { month: '2026-10', bps: 131 },
  ];

  it('acumula os meses depois do primeiro preço até o último', () => {
    // set e out: 1,0096 × 1,0131 − 1 = 2,2826% → 228 bps
    const r = compareWithOfficial(basket([{ from: '2026-08-10', to: '2026-10-20', fromCents: 1000, toCents: 1050 }]), official);
    expect(r).toEqual({ fromMonth: '2026-09', toMonth: '2026-10', lastPublished: '2026-10', bps: 228, partial: false, diffBps: 500 - 228 });
  });

  it('compara cada produto no próprio período, com o peso do preço inicial', () => {
    const monthly = Array.from({ length: 12 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, '0')}`, bps: 100 }));
    // Dois produtos de mesmo preço, cada um sobe 1% num mês com IPCA de 1%: acompanhou.
    const r = compareWithOfficial(basket([
      { from: '2026-01-15', to: '2026-02-15', fromCents: 1000, toCents: 1010 },
      { from: '2026-09-15', to: '2026-10-15', fromCents: 1000, toCents: 1010 },
    ]), monthly);
    expect(r).toMatchObject({ fromMonth: '2026-02', toMonth: '2026-10', bps: 100, diffBps: 0 });

    // Peso: produto caro (3×) com 2 meses de IPCA, barato com nenhum mês (mesmo mês).
    const w = compareWithOfficial(basket([
      { from: '2026-01-15', to: '2026-03-15', fromCents: 3000, toCents: 3060 },
      { from: '2026-05-02', to: '2026-05-20', fromCents: 1000, toCents: 1000 },
    ]), monthly);
    // 3000 × 1,01² = 3060,3 ; (3060,3 + 1000) / 4000 − 1 = 1,5075% → 151 bps
    expect(w).toMatchObject({ bps: 151, diffBps: 150 - 151 });
  });

  it('não diz acima ou abaixo quando o IBGE ainda não divulgou o fim do período de algum produto', () => {
    const r = compareWithOfficial(basket([
      { from: '2026-08-10', to: '2026-10-20', fromCents: 1000, toCents: 1010 },
      { from: '2026-08-10', to: '2026-12-05', fromCents: 1000, toCents: 1100 },
    ]), official);
    expect(r).toMatchObject({ fromMonth: '2026-09', toMonth: '2026-12', lastPublished: '2026-10', bps: null, partial: true, diffBps: null });
  });

  it('sem produto atravessando um mês, ou com mês faltando, não compara', () => {
    expect(compareWithOfficial(basket([{ from: '2026-10-01', to: '2026-10-30', fromCents: 1000, toCents: 1100 }]), official)).toBeNull();
    expect(compareWithOfficial(basket([{ from: '2026-07-01', to: '2026-10-30', fromCents: 1000, toCents: 1100 }]), [official[0]!, official[2]!])).toBeNull();
    expect(compareWithOfficial(null, official)).toBeNull();
    expect(compareWithOfficial(basket([{ from: '2026-08-01', to: '2026-10-01', fromCents: 1000, toCents: 1100 }]), null)).toBeNull();
  });

  it('atravessa a virada do ano', () => {
    const r = compareWithOfficial(basket([{ from: '2025-12-15', to: '2026-01-15', fromCents: 1000, toCents: 1005 }]), [{ month: '2026-01', bps: 50 }]);
    expect(r).toMatchObject({ fromMonth: '2026-01', toMonth: '2026-01', bps: 50, diffBps: 0 });
  });

  it('formata o mês em português', () => {
    expect(formatMonthBr('2026-10')).toBe('out/2026');
    expect(formatMonthBr('2026-01')).toBe('jan/2026');
  });
});

describe('fetchOfficialFoodInflation', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const okJson = [header, row('202610', '1.31')];

  it('busca a URL pública do IBGE sem credenciais e guarda em cache', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => okJson });
    const now = Date.UTC(2026, 11, 15);
    expect(await fetchOfficialFoodInflation({ fetchImpl, now })).toEqual([{ month: '2026-10', bps: 131 }]);
    expect(fetchImpl).toHaveBeenCalledWith(IBGE_FOOD_IPCA_URL, expect.objectContaining({ credentials: 'omit' }));

    const again = vi.fn();
    expect(await fetchOfficialFoodInflation({ fetchImpl: again, now: now + 60_000 })).toEqual([{ month: '2026-10', bps: 131 }]);
    expect(again).not.toHaveBeenCalled();

    // Cache vencido (mais de 12 horas): busca de novo.
    const later = vi.fn().mockResolvedValue({ ok: true, json: async () => okJson });
    await fetchOfficialFoodInflation({ fetchImpl: later, now: now + 13 * 60 * 60 * 1000 });
    expect(later).toHaveBeenCalledTimes(1);
  });

  it('falha em silêncio: erro de rede, status ruim, JSON estranho', async () => {
    expect(await fetchOfficialFoodInflation({ fetchImpl: vi.fn().mockRejectedValue(new Error('rede')) })).toBeNull();
    expect(await fetchOfficialFoodInflation({ fetchImpl: vi.fn().mockResolvedValue({ ok: false, json: async () => okJson }) })).toBeNull();
    expect(await fetchOfficialFoodInflation({ fetchImpl: vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }) })).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('desiste quando o IBGE demora', async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = vi.fn((_url: string, init?: RequestInit) => new Promise<never>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('abortado')));
      }));
      const p = fetchOfficialFoodInflation({ fetchImpl, timeoutMs: 1000 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(await p).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('ignora cache adulterado', async () => {
    localStorage.setItem('qf:ibge-ipca-alimentacao-domicilio:v1', JSON.stringify({ savedAt: Date.now(), months: [{ month: 'x', bps: 1 }] }));
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => okJson });
    await fetchOfficialFoodInflation({ fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
