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

const basket = (from: string, to: string, bps = 500): BasketInflation => ({
  bps, firstTotalCents: 1000 as Centavos, lastTotalCents: 1050 as Centavos, products: 2, from, to, topRises: [],
});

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
    const r = compareWithOfficial(basket('2026-08-10', '2026-10-20', 500), official);
    expect(r).toEqual({ fromMonth: '2026-09', toMonth: '2026-10', bps: 228, partial: false, diffBps: 272 });
  });

  it('marca como parcial e não compara quando o IBGE ainda não divulgou o fim do período', () => {
    const r = compareWithOfficial(basket('2026-08-10', '2026-12-05', 100), official);
    // A cesta inclui novembro e dezembro, que o IBGE não divulgou: sem acima/abaixo.
    expect(r).toMatchObject({ fromMonth: '2026-09', toMonth: '2026-10', bps: 228, partial: true, diffBps: null });
  });

  it('sem mês divulgado no período, ou com mês faltando, não compara', () => {
    expect(compareWithOfficial(basket('2026-10-01', '2026-10-30'), official)).toBeNull();
    expect(compareWithOfficial(basket('2026-11-01', '2026-12-10'), official)).toBeNull();
    expect(compareWithOfficial(basket('2026-07-01', '2026-10-30'), [official[0]!, official[2]!])).toBeNull();
    expect(compareWithOfficial(null, official)).toBeNull();
    expect(compareWithOfficial(basket('2026-08-01', '2026-10-01'), null)).toBeNull();
  });

  it('atravessa a virada do ano', () => {
    const r = compareWithOfficial(basket('2025-12-15', '2026-01-15'), [{ month: '2026-01', bps: 50 }]);
    expect(r).toMatchObject({ fromMonth: '2026-01', toMonth: '2026-01', bps: 50 });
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
