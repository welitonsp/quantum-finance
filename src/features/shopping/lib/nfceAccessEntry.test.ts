import { describe, expect, it } from 'vitest';
import { parseGoNfceAccessEntry } from './nfceAccessEntry';

const KEY = '52260711222333000181650010000001231123456780';

describe('entrada assistida NFC-e de Goiás', () => {
  it('valida a chave por dígito e tipo de nota, sem pôr a chave no link da consulta manual', () => {
    const result = parseGoNfceAccessEntry(KEY);
    expect(result).toMatchObject({ key: KEY, mode: 'key' });
    expect(result?.consultationUrl).not.toContain(KEY);
    expect(parseGoNfceAccessEntry(KEY.slice(0, -1) + '1')).toBeNull();
    expect(parseGoNfceAccessEntry('1' + KEY)).toBeNull();
  });

  it('usa apenas o parâmetro da nota na URL oficial ao ler o QR Code', () => {
    const qr = parseGoNfceAccessEntry(`https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?tema=claro&p=${KEY}%7C3%7C1`);
    expect(qr).toMatchObject({ key: KEY, mode: 'qr' });
    const url = new URL(qr!.consultationUrl);
    expect(url.searchParams.get('p')).toBe(`${KEY}|3|1`);
    expect(url.searchParams.has('tema')).toBe(false);
    expect(parseGoNfceAccessEntry(`https://example.org/?p=${KEY}`)).toBeNull();
  });
});
