/**
 * Guia de preenchimento da declaração, ficha a ficha (TX01 lote 5).
 *
 * Diz em que ficha do programa da Receita cada valor da simulação entra, de qual
 * documento ele vem e o que conferir antes de enviar. Só usa valores reais que o
 * usuário informou; nunca sugere valor, ajusta número para "melhorar" a declaração
 * nem substitui o programa oficial ou um contador.
 */
import { formatBRL } from '../../../shared/types/money';
import { payerLabel, type PayerIncome } from './payers';
import { eligibleForPrivatePension, type AnnualInput, type AnnualResult } from './taxEngine';

export interface GuideField {
  field: string;
  /** Valor da simulação; null quando vem direto de um documento. */
  valueCents: number | null;
  source: string;
}

export interface GuideCheck {
  level: 'warning' | 'info';
  text: string;
}

export interface GuideSection {
  ficha: string;
  fields: GuideField[];
  checks: GuideCheck[];
}

export interface FilingGuide {
  model: 'completa' | 'simplificada' | null;
  sections: GuideSection[];
  disclaimer: string;
}

const DISCLAIMER =
  'Guia de orientação: confira os nomes dos campos no programa da Receita do ano e informe só valores que constam nos seus documentos. Não substitui um contador.';

function payerFields(payer: PayerIncome, prefix = ''): GuideField[] {
  const source = 'Informe de rendimentos';
  return [
    { field: `${prefix}Rendimentos recebidos de pessoa jurídica`, valueCents: payer.taxableCents, source: `${source} da fonte pagadora` },
    { field: `${prefix}Contribuição previdenciária oficial`, valueCents: payer.officialPensionCents, source },
    { field: `${prefix}Imposto retido na fonte`, valueCents: payer.withholdingCents, source },
    { field: `${prefix}13º salário`, valueCents: payer.decimoCents, source },
    { field: `${prefix}IRRF sobre o 13º salário`, valueCents: payer.decimoWithholdingCents, source },
  ];
}

export function buildFilingGuide(input: AnnualInput, result: AnnualResult | null, payers: readonly PayerIncome[] = []): FilingGuide {
  const best = result?.best ?? null;
  const model = best ? (best.model === 'complete' ? 'completa' : 'simplificada') : null;
  const dependents = input.dependents ?? 0;
  const official = input.officialPensionCents ?? 0;
  const privatePension = input.privatePensionCents ?? 0;
  const health = input.healthCents ?? 0;
  const alimony = input.alimonyCents ?? 0;
  const education = (input.educationByPersonCents ?? []).reduce((s, v) => s + v, 0);
  const decimo = input.exclusive?.decimoCents ?? 0;
  const decimoWithholding = input.exclusive?.decimoWithholdingCents ?? 0;
  const sections: GuideSection[] = [];

  sections.push({
    ficha: 'Identificação do Contribuinte',
    fields: [{ field: 'Dados pessoais, endereço e ocupação', valueCents: null, source: 'Seus documentos; confira se estão atualizados' }],
    checks: [],
  });

  if (dependents > 0) {
    sections.push({
      ficha: 'Dependentes',
      fields: [{ field: `${dependents} dependente(s), cada um com CPF e relação de dependência`, valueCents: null, source: 'Documentos de cada dependente' }],
      checks: [
        { level: 'warning', text: 'Rendimentos e bens de cada dependente também entram na sua declaração, nas fichas próprias, marcados como do dependente.' },
        { level: 'info', text: 'O mesmo dependente não pode aparecer em outra declaração.' },
      ],
    });
  }

  const incomeChecks: GuideCheck[] = [];
  if (input.taxableIncomeCents > 0 && input.withholdingCents * 40 > input.taxableIncomeCents * 11) {
    incomeChecks.push({ level: 'warning', text: 'O imposto retido parece alto demais para os rendimentos informados: confira se não somou descontos que não são imposto.' });
  }
  if (decimo > 0 || decimoWithholding > 0) {
    incomeChecks.push({ level: 'info', text: 'O 13º e o imposto sobre ele têm campos próprios no informe e na ficha; não some ao rendimento tributável.' });
  }
  incomeChecks.push({ level: 'info', text: 'Use uma linha por fonte pagadora, com o CNPJ do informe de rendimentos.' });
  sections.push({
    ficha: 'Rendimentos Tributáveis Recebidos de Pessoa Jurídica',
    fields: payers.length > 1
      ? payers.flatMap((payer, i) => payerFields(payer, `${payerLabel(i, payer.name)}: `))
      : payerFields({
        name: '', taxableCents: input.taxableIncomeCents, officialPensionCents: official,
        withholdingCents: input.withholdingCents, decimoCents: decimo, decimoWithholdingCents: decimoWithholding,
      }),
    checks: incomeChecks,
  });

  const payments: GuideField[] = [];
  if (health > 0) payments.push({ field: 'Despesas médicas e plano de saúde (um lançamento por prestador)', valueCents: health, source: 'Recibos e notas com CNPJ/CPF do prestador; informe do plano de saúde' });
  if (education > 0) payments.push({ field: 'Instrução (um lançamento por escola e por aluno)', valueCents: education, source: 'Declaração ou recibos da instituição de ensino' });
  if (privatePension > 0) payments.push({ field: 'Previdência complementar (PGBL/FAPI)', valueCents: privatePension, source: 'Informe da entidade de previdência' });
  if (alimony > 0) payments.push({ field: 'Pensão alimentícia judicial ou por escritura', valueCents: alimony, source: 'Decisão judicial ou escritura e comprovantes' });
  if (payments.length > 0) {
    const checks: GuideCheck[] = [
      { level: 'info', text: 'Informe o CPF ou CNPJ de quem recebeu cada pagamento e a quem ele se refere (você ou dependente). Valores reembolsados pelo plano não entram.' },
    ];
    if (model === 'simplificada') checks.push({ level: 'info', text: 'Na simplificada essas despesas não reduzem o imposto, mas declare os pagamentos que o programa pedir, como constam nos comprovantes.' });
    if (privatePension > 0 && !eligibleForPrivatePension(input)) {
      checks.push({ level: 'warning', text: 'O PGBL/FAPI só é dedutível neste cenário com contribuição ou recebimento de aposentadoria ou pensão do RGPS ou RPPS.' });
    }
    sections.push({ ficha: 'Pagamentos Efetuados', fields: payments, checks });
  }

  sections.push({
    ficha: 'Bens e Direitos',
    fields: [{ field: 'Contas, aplicações, imóveis e veículos com a situação em 31/12 do ano anterior e do ano-calendário', valueCents: null, source: 'Informes dos bancos e corretoras; documentos dos bens' }],
    checks: [
      { level: 'info', text: 'Imóvel ou veículo financiado, com o próprio bem em garantia: some à situação do ano anterior o que foi pago no ano, com juros e encargos. O preço total do contrato não entra.' },
      { level: 'info', text: 'Bens ficam pelo custo de aquisição, não pelo valor de mercado. Contas e investimentos pelo saldo em 31/12 dos informes.' },
      { level: 'warning', text: 'O aumento do patrimônio no ano precisa caber na renda disponível (rendimentos menos imposto e gastos). Uma declaração completa e coerente é a que mais ajuda em análises de crédito; nunca use valores que não sejam os reais.' },
    ],
  });

  sections.push({
    ficha: 'Dívidas e Ônus Reais',
    fields: [{ field: 'Empréstimos sem bem em garantia, com saldo acima de R$ 5.000,00 em 31/12', valueCents: null, source: 'Informes das instituições financeiras' }],
    checks: [
      { level: 'warning', text: 'O saldo do financiamento da casa (SFH) ou de bem em alienação fiduciária, hipoteca ou penhor não entra aqui. Ele aparece só em Bens e Direitos, pelo valor já pago.' },
    ],
  });

  if (best && result) {
    const balanceText = result.projectedRefundCents > 0
      ? `restituição estimada de ${formatBRL(result.projectedRefundCents)}`
      : result.projectedTaxDueCents > 0 ? `imposto a pagar estimado de ${formatBRL(result.projectedTaxDueCents)}` : 'saldo zero';
    sections.push({
      ficha: 'Resumo da Declaração',
      fields: [{ field: `Escolha da forma de tributação: ${model}`, valueCents: best.assessedTaxCents, source: 'Simulação desta tela (imposto devido)' }],
      checks: [{ level: 'info', text: `O programa da Receita deve chegar perto de: ${balanceText}. Diferença grande indica campo digitado de forma diferente.` }],
    });
  }

  return { model, sections, disclaimer: DISCLAIMER };
}
