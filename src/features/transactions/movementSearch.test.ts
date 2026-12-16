import { it, expect, describe } from 'vitest';
import { parseSearch, matches, lastDays, readAmount } from './movementSearch';
import { toCentavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

const row: Transaction = {
  description: 'Pix DEMAE • Água', category: 'Moradia', id:'a', type:'saida', accountId:'c',
  source:'ofx', date:'2026-12-15', value_cents: toCentavos(93.56), tags:['casa'],
};
const accepts = (text: string, tx = row) => matches(tx, parseSearch(text,2026,new Date(2026,11,15)),
  {accounts:new Map([['c','Conta corrente']]), cards:new Map([['v','Nubank']])});

describe('busca combinada em português', () => {
  it.each(['93,56','93.56','R$ 93,56','>=93,56','<=93,56','>93,55','<93,57','93 a 93,56',
    'entre 93 e 94', 'agua moradia', 'conta corrente','casa', 'DEMAE 2026','ano 2026','PIX dezembro',
    'água últimos 90 dias', '15/12/2026', 'Despesas não conciliadas', 'DEMAE >90 dezembro 2026',
    'DEMAE 93,56', '  DEmae   Água ', 'Pix 90 a 100'])('inclui %s', q => expect(accepts(q)).toBe(true));
  it.each(['93,55','93.57','>93,56','<93,56','100 a 500', 'DEMAE 2025','pix novembro',
    '14/12/2026','entradas','transferências','Cartão Nubank','100 a 90','31/02/2026','R$ x','93,567','0'])('exclui %s', q => expect(accepts(q)).toBe(false));
  it('trata números, aspas, cartão, destino e ausência de valor', () => {
    expect(accepts('Cartão Nubank',{...row,cardId:'v'})).toBe(true);
    expect(accepts('conta corrente',{...row,accountId:'b',toAccountId:'c', type:'transferencia'})).toBe(true);
    expect(accepts('"2026"',{...row,description:'Loja 2026'})).toBe(true);
    expect(accepts('2026',{...row,value_cents:toCentavos(2026)})).toBe(true);
    expect(accepts('R$ 1.234,56',{...row,value_cents:toCentavos(1234.56)})).toBe(true);
    expect(accepts('0',{id:'x',date:'',description:'',category:'',type:'saida',schemaVersion:2})).toBe(false);
    expect(accepts('não conciliadas',{...row,reconciliationStatus:'reconciled'})).toBe(false);
    expect(accepts('não conciliadas',{...row,source:'manual'})).toBe(false);
    expect(parseSearch('entre 1000 e 2026')).toMatchObject({min:100000,max:202600});
    expect(parseSearch('2000 a 2026')).toMatchObject({min:200000,max:202600});
    expect(parseSearch('>= 2026')).toMatchObject({min:202600});
    expect(readAmount('1.234')).toBe(123400);
    expect(readAmount('932,123')).toBeNull();
  });
  it('calendário civil inclui hoje, ano anterior e dia bissexto', () => {
    expect(lastDays(7,new Date(2026,0,2))).toEqual({from:'2025-12-27',to:'2026-01-02'});
    expect(parseSearch('fevereiro 2024').period).toEqual({from:'2024-02-01',to:'2024-02-29'});
    expect(parseSearch('últimos 0 dias').error).toBeTruthy();
  });
});
