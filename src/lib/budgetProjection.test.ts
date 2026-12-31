import { expect, it } from 'vitest';
import { budgetProjection, categorySpend } from './budgetProjection';
import type { Transaction } from '../shared/types/transaction';
import { toCentavos } from '../shared/types/money';

const months = ['2025-12','2026-01','2026-02','2026-03','2026-04','2026-05'];
function tx(date:string, value:number, changes: Partial<Transaction> = {}): Transaction {
  return {id:date, date, description:'Mercado', category:'Alimentação', type:'saida', value_cents:toCentavos(value), ...changes};
}
const history = (rest: number[]) => months.flatMap((m,i) => [tx(m+'-03',600),tx(m+'-22',rest[i]!)]);
const usual = history([100,100,100,100,100,100]);
const forecast = (rows: Transaction[], complete = true, spent = 600) =>
  budgetProjection(rows,' alimentação ','2026-06-15',toCentavos(spent),complete);

it('evita multiplicar uma compra grande do início do mês e recalcula ao corrigir o histórico',()=>{
  expect(forecast(usual)).toEqual({cents:70000,wins:3});
  expect(forecast([...usual,tx('2026-04-18',100),tx('2026-05-19',100)])).toEqual({cents:80000,wins:3});
  expect(forecast(history([900,900,900,100,100,100])).wins).toBe(0);
});
it('recusa vitória por contagem quando o erro acumulado é maior',()=>{
  expect(forecast(history([100,100,100,350,340,640])).wins).toBe(0);
});
it('não aprende de meses ausentes, incompletos ou com lançamentos futuros na categoria',()=>{
  for (const rows of [usual.slice(2),[...usual,tx('2026-06-20',400)],usual.map(t=>({...t,isDeleted:true}))]) {
    expect(forecast(rows)).toEqual({cents:120000,wins:0});
  }
  expect(forecast(usual,false).wins).toBe(0);
  expect(forecast(usual,true,10).wins).toBe(0);
  expect(budgetProjection(usual,'Alimentação','2026-06-30',toCentavos(600),true)).toEqual({cents:60000,wins:0});
});
it('não interfere no gasto real, exclui fatura, removidos, outras categorias e desconta estorno',()=>{
  const data = [tx('2026-06-01',600),tx('2026-06-02',200,{paidInvoiceMonth:'2026-05'}),
    tx('2026-06-03',100,{category:'Lazer'}),tx('2026-06-04',20,{type:'entrada',description:'ESTORNO',cardId:'c'}),
    tx('2026-06-05',400,{isDeleted:true})];
  expect(categorySpend(data,'alimentação','2026-06')).toBe(58000);
});
