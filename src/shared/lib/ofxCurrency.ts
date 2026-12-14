export const OFX_UNSUPPORTED_CURRENCY = 'OFX_UNSUPPORTED_CURRENCY';
export const OFX_UNSUPPORTED_CURRENCY_MESSAGE =
  'Não foi possível confirmar os valores do OFX em reais. Exporte um extrato em reais (BRL). Nenhum lançamento foi importado nem o saldo foi ajustado.';

function valuesOf(text: string, tag: 'CURDEF' | 'CURSYM'): string[] {
  const fields = new RegExp('<(?:[\\w.-]+:)?' + tag + '(?=[\\s/>])[^>]*>([^<]*)', 'gi');
  return [...text.matchAll(fields)].map(field => field[1]?.trim().toUpperCase() ?? '');
}

/**
 * O livro do Quantum é em reais. OFX Banking 2.3 §5.2: CURDEF é a moeda
 * padrão; CURRENCY se refere a valores ainda não convertidos, enquanto
 * ORIGCURRENCY pode descrever a origem de um valor já convertido.
 */
export function requireBrlOFX(text: string): void {
  const markup = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const defaults = valuesOf(markup, 'CURDEF');
  const blocks = [...markup.matchAll(/<(?:[\w.-]+:)?CURRENCY(?=[\s/>])/gi)];
  const currencies = [...markup.matchAll(/<(?:[\w.-]+:)?CURRENCY\s*>([\s\S]*?)<\/(?:[\w.-]+:)?CURRENCY\s*>/gi)];
  const foreignOrAmbiguous = defaults.length > 1 || defaults.some(value => value !== 'BRL')
    || blocks.length !== currencies.length || currencies.some(block => {
      const symbols = valuesOf(block[1] ?? '', 'CURSYM');
      return symbols.length !== 1 || symbols[0] !== 'BRL';
    });
  // Sem declaração explícita e sem indício de moeda estrangeira, manter OFX legado.
  if (foreignOrAmbiguous) {
    throw Object.assign(new Error(OFX_UNSUPPORTED_CURRENCY_MESSAGE), { code: OFX_UNSUPPORTED_CURRENCY });
  }
}
