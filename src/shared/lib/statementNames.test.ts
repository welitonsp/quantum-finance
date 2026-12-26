import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskPII as maskClient } from './piiMasker';
import { maskPII as maskServer } from '../../../supabase/functions/quantum-ai/prompt';

// Nomes fictícios, nos formatos reais dos extratos.
const HIDDEN = [
  ['PIX QRS MARIA SOUZA12/11', 'PIX QRS [NOME]'],
  ['PIX QRS MARIA SOUZA', 'PIX QRS [NOME]'],
  ['pix qrs maria souza', 'pix qrs [NOME]'],
  ['PIX QRS JOSE S A 02/10', 'PIX QRS [NOME] 02/10'],
  ['TED 001.0001 JOAO DA SILVA', 'TED 001.0001 [NOME]'],
  ['TED 104 0001 JOAO S P', 'TED 104 0001 [NOME]'],
  ['TED JOAO DA SILVA', 'TED [NOME]'],
  ['TED RECEBIDA JOAO DA SILVA', 'TED RECEBIDA [NOME]'],
  ['DOC 237 0001 ANTÔNIO ÁVILA', 'DOC 237 0001 [NOME]'],
  ['SISPAG JOAO DA SILVA', 'SISPAG [NOME]'],
  ['PIX JOAO DA SILVA', 'PIX [NOME]'],
  ['Pix - João da Silva', 'Pix [NOME]'],
  ['PIX ENVIADO JOAO DA SILVA', 'PIX ENVIADO [NOME]'],
  ['Transferência enviada pelo Pix - João da Silva - 123', 'Transferência enviada pelo Pix [NOME] - 123'],
] as const;

const KEPT = [
  'PIX QRS SUPERMERCADO BOM12/11',
  'PIX QRS AUTO POSTO SUL',
  'DA DEMAE 123',
  'ITAU BLACK 1234',
  'REND PAGO APLIC AUT MAIS',
  'Quanto gastei com pix este mês?',
  'Minha TED já caiu na conta?',
  'recebi uma ted de 500 reais',
  'Supermercado Extra compra',
];

describe.each([['app', maskClient], ['servidor', maskServer]])('nomes em extratos (%s)', (_where, mask) => {
  it.each(HIDDEN)('oculta o nome em "%s"', (input, expected) => {
    expect(mask(input)).toBe(expected);
  });

  it.each(HIDDEN)('mascarar duas vezes dá o mesmo resultado: "%s"', (input) => {
    expect(mask(mask(input))).toBe(mask(input));
  });

  it.each(KEPT)('preserva "%s"', (input) => {
    expect(mask(input)).toBe(input);
  });

  it('não confunde o intermediador Mercado Pago com comércio', () => {
    expect(mask('PIX QRS MERCADO PAGO JOAO')).not.toContain('JOAO');
  });

  it('não atravessa linhas nem apaga o valor informado', () => {
    expect(mask('TED\nJoao')).toBe('TED\nJoao');
    expect(mask('TED JOAO SILVA 500 reais')).toBe('TED [NOME] 500 reais');
  });
});

it('a cópia da função de borda é idêntica à do app', () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
  expect(read('supabase/functions/quantum-ai/statementNames.ts')).toBe(read('src/shared/lib/statementNames.ts'));
});
