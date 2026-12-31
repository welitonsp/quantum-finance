/**
 * Motor de detecção de tarifas bancárias recorrentes.
 *
 * Analisa transações de saída em busca de cobranças com padrão recorrente:
 * - mesma descrição normalizada aparecendo em múltiplos meses
 * - valores típicos de tarifas (abaixo de um limiar configurável)
 * - coincidência com palavras-chave de tarifas bancárias comuns
 *
 * Motor puro: zero I/O, zero float, Decimal.js para somas.
 */

import Decimal from 'decimal.js';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { addCentavos, toCentavos } from '../shared/types/money';

// ──────────────────────────────────────────────
// Tipos públicos
// ──────────────────────────────────────────────

export type TarifaRisco = 'alto' | 'medio' | 'baixo';

export interface TarifaDetectada {
  /** Descrição normalizada que identifica a cobrança */
  descricaoNormalizada: string;
  /** Exemplo de descrição original para exibição */
  descricaoExemplo: string;
  /** Meses em que apareceu (YYYY-MM) */
  meses: string[];
  /** Frequência: quantos meses distintos */
  frequencia: number;
  /** Valor mais recente em centavos */
  ultimoValorCents: Centavos;
  /** Total cobrado no período analisado */
  totalCobradoCents: Centavos;
  /** O que foi cobrado no período, levado a 12 meses. */
  projecaoAnualCents: Centavos;
  /** Nível de risco: alto = tarifa quase certa, medio = suspeito, baixo = possível */
  risco: TarifaRisco;
  /** Razões que justificam a classificação */
  razoes: string[];
}

export interface AntiTarifaRelatorio {
  tarifas: TarifaDetectada[];
  totalEstimadoAnualCents: Centavos;
  periodoAnalisadoMeses: number;
  transacoesAnalisadas: number;
}

// ──────────────────────────────────────────────
// Palavras-chave de tarifas bancárias
// ──────────────────────────────────────────────

const KEYWORDS_ALTO_RISCO = [
  'tarifa', 'tar ', 'manutenção', 'manutencao', 'mensalidade conta',
  'pacote serviços', 'pacote servicos', 'pacote', 'cesta', 'anuidade',
  'seguro prestamista', 'seguro saldo', 'seguro cartao',
  'cobrança bancária', 'cobranca bancaria',
  'taxa adm', 'taxa administração', 'taxa administracao',
  'iof', 'juros', 'encargo', 'mora ', 'cheque especial', 'limite da conta',
  'rotativo', 'cpmf', 'ted banco',
];

/**
 * Juros, IOF e encargos não têm valor "típico": juros do cheque especial de
 * R$ 300 é exatamente o que o usuário mais precisa ver. Para esses, o teto de
 * valor não vale.
 */
const KEYWORDS_SEM_TETO = ['iof', 'juros', 'encargo', 'mora ', 'cheque especial', 'limite da conta', 'rotativo'];

const KEYWORDS_MEDIO_RISCO = [
  'seguro', 'proteção', 'protecao', 'cobertura',
  'serviço adicional', 'servico adicional', 'taxa',
  'débito automático banco', 'debito automatico banco',
  'extrato', 'compensação', 'compensacao',
];

/** Categoria que o próprio usuário (ou a categorização) já marcou como tarifa. */
const CATEGORIA_TARIFA = 'tarifas bancárias';

/**
 * Categorias de consumo: compra repetida de padaria, Uber ou iFood não é
 * tarifa. Só entram se a descrição tiver um termo forte de tarifa.
 */
const CATEGORIAS_CONSUMO = new Set([
  'alimentação', 'restaurantes', 'transporte', 'lazer', 'vestuário', 'viagem',
  'pets', 'cuidados pessoais', 'saúde', 'educação', 'filhos', 'presentes/doações',
  'moradia', 'contas da casa',
]);

// Valor máximo considerado típico de tarifa: R$ 80,00
const LIMIAR_TARIFA_CENTS = 8000 as Centavos;
// Mínimo de aparições para considerar recorrente
const MIN_FREQUENCIA = 2;
// Janela de análise padrão: 12 meses
const JANELA_MESES = 12;

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function normalizarDescricao(desc: string): string {
  return desc
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    // números (datas, mês/ano, ids) mudam todo mês: "TAR PACOTE 11/26"
    // e "TAR PACOTE 12/26" são a mesma cobrança
    .replace(/[^a-z ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getYearMonth(date: string): string {
  return date.slice(0, 7); // YYYY-MM
}

/** YYYY-MM de `meses` meses atrás, no fuso local (sem toISOString/UTC). */
function mesesAtras(meses: number, hoje: Date = new Date()): string {
  const total = hoje.getFullYear() * 12 + hoje.getMonth() - meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function canonicalCents(tx: Transaction): Centavos {
  if (tx.value_cents !== undefined) return tx.value_cents;
  return toCentavos(tx.value ?? 0);
}

function contemKeyword(desc: string, keywords: string[]): boolean {
  // Começo de palavra: "tar" casa com "TAR PACOTE" e não com "guitarra", "mora" não casa
  // com "amora", e "encargo" ainda casa com "encargos". "tar " e "mora " pedem a palavra
  // inteira ("mora" não é "moradia").
  const padded = ` ${desc} `;
  return keywords.some((kw) => padded.includes(` ${kw.trimStart()}`));
}

function categoriaNorm(tx: Transaction): string {
  return (tx.category ?? '').trim().toLowerCase();
}

function classificarRisco(
  descNorm: string,
  frequencia: number,
  valorCents: Centavos,
  categoriaTarifa: boolean,
): { risco: TarifaRisco; razoes: string[] } {
  const razoes: string[] = [];
  let pontos = 0;

  if (categoriaTarifa) {
    pontos += 3;
    razoes.push('Lançamento está na categoria Tarifas Bancárias');
  }
  if (contemKeyword(descNorm, KEYWORDS_ALTO_RISCO)) {
    pontos += 3;
    razoes.push('Descrição contém termo típico de tarifa, juros ou encargo bancário');
  } else if (contemKeyword(descNorm, KEYWORDS_MEDIO_RISCO)) {
    pontos += 1;
    razoes.push('Descrição contém termo suspeito de cobrança');
  }

  if (frequencia >= 6) {
    pontos += 2;
    razoes.push(`Aparece em ${frequencia} meses`);
  } else if (frequencia >= 3) {
    pontos += 1;
    razoes.push(`Aparece em ${frequencia} meses`);
  }

  if (valorCents <= LIMIAR_TARIFA_CENTS) {
    pontos += 1;
    razoes.push('Valor compatível com tarifas bancárias (até R$ 80)');
  }

  const risco: TarifaRisco = pontos >= 4 ? 'alto' : pontos >= 2 ? 'medio' : 'baixo';
  return { risco, razoes };
}

// ──────────────────────────────────────────────
// Motor principal
// ──────────────────────────────────────────────

interface Agrupado {
  descricaoExemplo: string;
  /** Algum lançamento do grupo está na categoria Tarifas Bancárias. */
  categoriaTarifa: boolean;
  /** Todos os lançamentos do grupo são de categorias de consumo. */
  soConsumo: boolean;
  meses: Set<string>;
  totalCents: Centavos;
  ultimoValorCents: Centavos;
  ultimaData: string;
}

/**
 * Detecta tarifas recorrentes nas transações dos últimos `janelaMeses` meses.
 */
export function detectarTarifas(
  transactions: Transaction[],
  janelaMeses = JANELA_MESES,
): AntiTarifaRelatorio {
  const limite = mesesAtras(janelaMeses);

  const saidas = transactions.filter(
    (tx) =>
      !tx.isDeleted &&
      (tx.type === 'saida' || tx.type === 'despesa') &&
      // o mês de hoje conta: 12 meses são este e os 11 anteriores
      getYearMonth(tx.date) > limite,
  );

  // Agrupa por descrição normalizada
  const grupos = new Map<string, Agrupado>();

  for (const tx of saidas) {
    const norm = normalizarDescricao(tx.description);
    const ym = getYearMonth(tx.date);
    const cents = canonicalCents(tx);
    const cat = categoriaNorm(tx);
    const ehTarifa = cat === CATEGORIA_TARIFA;
    const ehConsumo = CATEGORIAS_CONSUMO.has(cat);

    const existing = grupos.get(norm);
    if (existing) {
      existing.categoriaTarifa ||= ehTarifa;
      existing.soConsumo &&= ehConsumo;
      existing.meses.add(ym);
      existing.totalCents = addCentavos(existing.totalCents, cents);
      if (tx.date > existing.ultimaData) {
        existing.ultimaData = tx.date;
        existing.ultimoValorCents = cents;
      }
    } else {
      grupos.set(norm, {
        descricaoExemplo: tx.description,
        categoriaTarifa: ehTarifa,
        soConsumo: ehConsumo,
        meses: new Set([ym]),
        totalCents: cents,
        ultimoValorCents: cents,
        ultimaData: tx.date,
      });
    }
  }

  const tarifas: TarifaDetectada[] = [];

  for (const [norm, grupo] of grupos.entries()) {
    const frequencia = grupo.meses.size;
    if (frequencia < MIN_FREQUENCIA) continue;
    if (!norm) continue;

    const termoForte = contemKeyword(norm, KEYWORDS_ALTO_RISCO);
    // Repetir todo mês não faz de uma compra uma tarifa: sem termo de cobrança bancária
    // nem a categoria, fica fora. No consumo (padaria, Uber) só vale o termo forte.
    const termoSuspeito = !grupo.soConsumo && contemKeyword(norm, KEYWORDS_MEDIO_RISCO);
    if (!grupo.categoriaTarifa && !termoForte && !termoSuspeito) continue;
    // acima de R$ 80 só entram juros/IOF/encargos ou o que já está na categoria
    const semTeto = grupo.categoriaTarifa || contemKeyword(norm, KEYWORDS_SEM_TETO);
    if (grupo.ultimoValorCents > LIMIAR_TARIFA_CENTS && !semTeto) continue;

    const { risco, razoes } = classificarRisco(norm, frequencia, grupo.ultimoValorCents, grupo.categoriaTarifa);

    // Custo por ano = o que foi cobrado de verdade no período, levado a 12 meses. Média
    // por mês em que apareceu × 12 cobraria todo mês o que só veio duas vezes no ano.
    const projecaoAnualCents = new Decimal(grupo.totalCents)
      .times(12)
      .dividedBy(janelaMeses)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber() as Centavos;

    tarifas.push({
      descricaoNormalizada: norm,
      descricaoExemplo: grupo.descricaoExemplo,
      meses: Array.from(grupo.meses).sort(),
      frequencia,
      ultimoValorCents: grupo.ultimoValorCents,
      totalCobradoCents: grupo.totalCents,
      projecaoAnualCents,
      risco,
      razoes,
    });
  }

  // Ordena: alto risco primeiro, depois por projeção anual desc
  const ordemRisco: Record<TarifaRisco, number> = { alto: 0, medio: 1, baixo: 2 };
  tarifas.sort((a, b) => {
    const dr = ordemRisco[a.risco] - ordemRisco[b.risco];
    return dr !== 0 ? dr : b.projecaoAnualCents - a.projecaoAnualCents;
  });

  // O custo estimado soma só o que provavelmente é tarifa (alto e médio).
  const totalEstimadoAnualCents = tarifas.filter((t) => t.risco !== 'baixo').reduce(
    (acc, t) => addCentavos(acc, t.projecaoAnualCents),
    0 as Centavos,
  );

  return {
    tarifas,
    totalEstimadoAnualCents,
    periodoAnalisadoMeses: janelaMeses,
    transacoesAnalisadas: saidas.length,
  };
}
