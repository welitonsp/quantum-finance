import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { maskPII, buildSafePromptRows } from './piiMasker';
import { contextLabel, maskPersonalDescription, maskProseNames } from './personalText';

// Todos os textos são fictícios.
const categorize = (t: string) => maskPersonalDescription(maskPII(t));
const chat = (t: string) => contextLabel(maskPII(t));

const PERSONAL = [
  'TED 001.1234.JOSE A LIMA', 'DEP CHEQUE PEDRO ALVES', 'ALUGUEL ANA PAULA', 'DR PAULO MENDES CARDIOLOGIA',
  'MARIA APARECIDA SOUZA', 'PENSAO ALIMENTICIA LUCAS', 'PIX TRANSF MARIA S 12/12', 'PIX QRS JOAO DA SILV24/12',
  'DIARISTA ZULMIRA', 'Pgto Clínica Psiquiátrica Vida', 'João Conceição', 'MESADA KAYKY',
];
const LEAK = /jose|lima|pedro|alves|ana|paul|mendes|maria|aparecida|souza|lucas|joao|joão|silv|zulmira|psiqui|cardio|concei|kayky/i;

describe('descrição enviada à IA', () => {
  it.each(PERSONAL)('não leva nome nem assunto sensível: "%s"', (text) => {
    expect(categorize(text)).not.toMatch(LEAK);
    expect(chat(text)).not.toMatch(LEAK);
  });

  it.each([...PERSONAL, 'KALUNGA', 'PADARIA DO JOAO', 'IFOOD'])('aplicar duas vezes dá o mesmo: "%s"', (text) => {
    expect(categorize(categorize(text))).toBe(categorize(text));
    expect(chat(chat(text))).toBe(chat(text));
  });

  it('na categorização, mantém a loja e o tipo de comércio', () => {
    expect(categorize('KALUNGA GOIANIA')).toBe('KALUNGA GOIANIA');
    expect(categorize('PADARIA DO JOAO')).toBe('PADARIA DO [NOME]');
    expect(categorize('IFOOD *LANCHES')).toBe('IFOOD *LANCHES');
    expect(categorize('Mensalidade março')).toBe('Mensalidade março');
  });

  it('assunto sensível vira rótulo geral', () => {
    expect(categorize('DROGASIL 1234')).toBe('SAUDE');
    expect(categorize('Dízimo')).toBe('DOACAO');
    expect(categorize('PENSAO ALIMENTICIA')).toBe('FAMILIA');
    expect(categorize('SINDICATO XYZ')).toBe('ASSOCIACAO');
  });

  it('no chat, só saem palavras conhecidas', () => {
    expect(chat('SUPERMERCADO ESTRELA DALVA 0123')).toBe('SUPERMERCADO');
    expect(chat('ZYLBERSZTAJN')).toBe('');
    expect(chat('Netflix')).toBe('Netflix');
  });

  it('buildSafePromptRows usa o nível certo para cada uso', () => {
    const rows = [{ id: 'a', description: 'KALUNGA' }];
    expect(buildSafePromptRows(rows)[0]!.description).toBe('');
    expect(buildSafePromptRows(rows, 'categorize')[0]!.description).toBe('KALUNGA');
  });
});

describe('pergunta escrita pela pessoa', () => {
  it('oculta nomes e preserva o resto', () => {
    expect(maskProseNames('Quanto paguei para Maria de Souza em março?')).toBe('Quanto paguei para [NOME] em março?');
    expect(maskProseNames('quanto recebi do joão?')).toBe('quanto recebi do [NOME]?');
    expect(maskProseNames('Ana Lima e Pedro')).toBe('[NOME] e [NOME]');
  });

  it.each([
    'Quanto gastei com saúde nos últimos 30 dias?',
    'Posso comprar um pinheiro de Natal e viajar para Porto Seguro?',
    'Quanto eu faria de economia em Vitória?',
  ])('não altera "%s"', (text) => expect(maskProseNames(text)).toBe(text));
});

it('a cópia da função de borda é idêntica à do app', () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
  expect(read('supabase/functions/quantum-ai/personalText.ts')).toBe(read('src/shared/lib/personalText.ts'));
});
