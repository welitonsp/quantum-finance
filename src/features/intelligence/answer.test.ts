import { continuation, type PurchaseReference } from './continuity';
import { expect, it, vi } from 'vitest';
import { answer, type Question } from './answer';
import { detectTopic, priority, unavailable, type DecisionContext } from './decisions';
import { records, type Sources } from './records';
import { mapBill } from '../bills/bills';
import { savePayrollPref } from '../remuneracao/payrollPayDay';
import { toCentavos as cents } from '../../shared/types/money';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { pickCitations } from '../ai-chat/chatContext';

const today = '2026-12-15';
const tx = (date:string, value:number, description='Internet'): Transaction => ({
  id: date, type:'saida', category:'Alimentação', value_cents:cents(value), date, description,
});
const card = { active:true, name:'Aurora', closingDay:10, dueDay:18, id:'c', metrics:{ effectiveAvailableCents:cents(500) } } as CreditCardWithMetrics;
const base: DecisionContext = { today, transactions:[tx('2026-12-04',130),tx('2026-11-04',100)], accounts:[], cards:[card],
  tasks:[{id:'a',active:true,description:'Internet',dueDay:4,category:'Casa',value:130}],
  debts:[], invoices:cents(150), assetsCents:cents(1500),cash:cents(1000) };
const bill = mapBill({ ref_id:'a',month:'2026-12',description:'Conta',amount_cents:20000,due_date:'2026-12-17',status:'a_vencer' });
function ask(text:string, data:Partial<DecisionContext>={}, sources:Partial<Sources>={}, options:Partial<Question>={}) {
  const topic = detectTopic(text);
  if (!topic) throw Error('unexpected route '+text);
  return answer({ uid:'u', text, topic, context:{...base,...data}, period:'2026-12', signal:new AbortController().signal,
    power:{ availableCents:cents(650), saldoCents:cents(1000),pendingCommitmentsCents:cents(200),cardInvoiceCents:cents(150) },
    ...options },{ ...records('',new AbortController().signal), bills:async()=>[bill], ...sources });
}
it('faz a conta à vista só uma vez e não despacha para registro',async()=>{
  const bills = vi.fn();
  expect(await ask('Posso gastar R$ 500 numa compra?',{},{bills})).toContain('150,00');
  expect(await ask('Posso comprar um notebook de 4 mil?')).toContain('3.350,00');
  expect(await ask('Posso comprar por R$ 650,01 no pix?')).toContain('0,01');
  expect(bills).not.toHaveBeenCalled();
  expect(detectTopic('Registre uma compra de R$ 20 no MEI')).toBeNull();
  expect(detectTopic('Quanto posso gastar hoje?')).toBeNull();
});
it('a conversa reaproveita a leitura confirmada do painel; lista inacessível não vira zero', async () => {
  const bills = vi.fn(async () => { throw Error('não deve consultar'); });
  const result = await ask('Quanto já devo?', { bills: [bill] }, { bills });
  expect(result).toContain('200,00');
  expect(bills).not.toHaveBeenCalled();
  expect(await ask('Quanto já devo?', { bills: null }, { bills })).toBe(unavailable);
  expect(bills).not.toHaveBeenCalled();
});

it('não recomenda compra se a margem recebida está marcada para conferência', async () => {
  expect(await ask('Posso comprar por R$ 400 à vista?',{}, {}, {
    power: { availableCents: cents(1000), saldoCents: cents(1000), pendingCommitmentsCents: cents(0), cardInvoiceCents: cents(0), commitmentsIssue: 'review' },
  })).toBe(unavailable);
});

it('recusa hipóteses ambíguas e base parcial',async()=>{
  expect(await ask('Posso comprar por 10 em 12x de 30?')).toContain('único valor');
  expect(await ask('Posso comprar por 1.500 com entrada de 300?')).toContain('financiamento');
  expect(await ask('Posso comprar por 10?',{},{},{power:null})).toBe(unavailable);
  expect(await ask('Posso comprar por 10 em 3x?',{cards:[card,{...card,id:'2',name:'Beta'}]})).toContain('nome do cartão');
});
it('combina vencimento após fechamento, limite, diferença de centavos e mês mais pesado',async()=>{
  const result=await ask('Posso comprar no Aurora por R$ 1.000 em 3x sem juros?');
  expect(result).toContain('333,34');
  expect(result).toContain('18/01/2027');
  expect(result).toContain('500,00');
  expect(result).toContain('Maior compromisso');
});
it('separa a previsão de salário das baixas de caixa',async()=>{
  savePayrollPref('u','Empresa','a',20);
  const payroll = async()=>[{label:'Empresa',reference:'2026-11',source:'1',net:cents(5000)}];
  const result=await ask('Quanto sobra até o próximo salário?',{},{payroll});
  expect(result).toContain('20/12/2026');
  expect(result).toContain('800,00');
  expect(result).not.toContain('5.800');
  expect(await ask('Quanto sobra até o próximo salário?',{},{payroll:async()=>[]})).toContain('folha recente');
});
it('prioriza o mesmo reajuste no resumo e na análise local',async()=>{
  const decision=priority(base.tasks!,base.transactions,today);
  expect(decision?.detail).toContain('360,00');
  expect(await ask('O que preciso revisar hoje?')).toContain(decision!.detail);
  expect(await ask('Meus contratos')).toContain('360,00');
  expect(await ask('Quais meus vencimentos?')).toContain('17/12/2026');
  expect(await ask('Minhas faturas')).toContain('150,00');
  expect(await ask('Meu patrimônio líquido')).toContain('1.350,00');
  expect(await ask('Meu patrimônio líquido',{assetsCents:null})).toBe(unavailable);
  expect(await ask('Minhas dívidas')).toContain('Nenhuma');
  expect(await ask('Vai faltar dinheiro?',{transactions:[]})).toContain('insuficiente');
});
it('separa gastos, notas, etiquetas, metas e cotas compartilhadas',async()=>{
  expect(await ask('Por que meus gastos aumentaram?')).toContain('30,00');
  expect(await ask('Resumo do MEI',{transactions:[{...tx(today,130),tags:['mei']}]})).toContain('-R$');
  expect(await ask('Minhas notas fiscais',{},{notes:async()=>[cents(70)]})).toContain('70,00');
  expect(await ask('Minhas cotas',{},{shares:async()=>[cents(21)]})).toContain('21,00');
  expect(await ask('Minhas metas',{},{goals:async()=>[{id:'g',name:'IPVA',deadline:'2027-02-01',targetCents:cents(500),currentCents:cents(100)}]})).toContain('450,00');
  expect(await ask('Meus investimentos')).toContain('Não há');
  expect(await ask('Provisões')).toContain('seis meses');
  expect(await ask('Histórico de alterações',{},{audit:async()=>null})).toContain('Nenhum');
});
it('cruza o limite do mercado com listas em aberto e o consumo registrado',async()=>{
  const budgets: Sources['budgets'] = async()=>[{ id:'b',category:'Alimentação',period:'monthly',month:'2026-12',
    targetAmount:200,targetAmountCents:cents(200),createdAt:0 }];
  expect(await ask('Meu orçamento',{},{budgets})).toContain('70,00');
  const lists = vi.fn().mockResolvedValue([{status:'open',items:[{estimatedTotalCents:4000}]}]);
  expect(await ask('Quanto posso gastar no mercado?',{},{budgets,lists})).toContain('30,00');
  lists.mockResolvedValue([{status:'open',scheduledDate:'2027-01-10',items:[{estimatedTotalCents:4000}]}]);
  const later = await ask('Quanto posso gastar no mercado?',{},{budgets,lists});
  expect(later).toMatch(/sobram R\$\s*70,00/);
  expect(later).toContain('em listas dos próximos meses');
});
it('ordena as fontes pela relevância antes da data',()=>{
  const rows = [tx(today,2,'Casa'),tx('2026-10-01',1,'Internet'),tx('2026-11-10',3,'Internet')];
  expect(pickCitations('internet',rows).map(t=>t.date)).toEqual(['2026-11-10','2026-10-01',today]);
});
it('não toma o modelo, a parcela ou uma medida pelo preço',async()=>{
  for(const item of ['um iPhone 15','em 6x de R$ 100','um pacote de 5 kg','por 10k']) {
    expect(await ask('Posso comprar '+item+'?')).toContain('único valor');
  }
  expect(await ask('Posso comprar por R$ 300 no Outro em 3x?')).toContain('nome do cartão');
  expect(await ask('Maiores gastos de novembro de 2026?')).toContain('100,00');
  expect(await ask('Maiores gastos de 2025?')).toContain('um mês');
  expect(detectTopic('Quanto devo poupar?')).toBeNull();
});
it('cruza só a simulação visível com o disponível',async()=>{
  const question = 'Como isso afeta meu saldo?';
  expect(await ask(question)).toContain('simulação aberta');
  expect(await ask(question,{scenario:{label:'Veículo',monthly:70000}})).toMatch(/faltam.*50,00/);
});
it('mantém preço e cartão na comparação e recalcula os vencimentos',async()=>{
  const refs: PurchaseReference[] = [];
  const onPurchase = (r:PurchaseReference) => { refs.push(r); };
  const data = { cards:[card,{...card,id:'2',name:'Beta'}] };
  await ask('Posso comprar por R$ 600 no Aurora em 3x?',data,{},{onPurchase});
  expect(refs).toEqual([{amount:60000,cardId:'c'}]);
  const ref = refs[0]!;
  const again = (text:string) => answer({ uid:'u',topic:'purchase', text, follow:continuation(text,ref),
    context:{...base,...data}, period:'2026-12', signal:new AbortController().signal,
    power:{availableCents:cents(650),saldoCents:cents(650),pendingCommitmentsCents:cents(0),cardInvoiceCents:cents(0)} },
    {...records('',new AbortController().signal),bills:async()=>[]});
  expect(await again('E se eu parcelar em 6x?')).toMatch(/Aurora.*600,00.*6x.*100,00/);
  expect(await again('E à vista?')).toMatch(/sobrariam.*50,00/);
  for (const text of ['E em 6x de R$ 200?', 'registre em 6x','E em 6x com juros?','E se eu pagar R$ 450?'])
    expect(continuation(text,ref)).toBeNull();
  expect(continuation('E em 6x?',null)).toBeNull();
});

it('explica a mesma projeção do orçamento sem somar a lista ao histórico',async()=>{
  const transactions = ['06','07','08','09','10','11'].flatMap(m=>[
    tx('2026-'+m+'-01',600),tx('2026-'+m+'-20',100),
  ]).concat(tx('2026-12-01',600));
  const budgets: Sources['budgets'] = async()=>[{id:'b',category:'Alimentação',period:'monthly',month:'2026-12',
    targetAmount:1000,targetAmountCents:cents(1000),createdAt:0}];
  const lists = vi.fn().mockResolvedValue([{status:'open',items:[{estimatedTotalCents:4000}]}]);
  const answer = await ask('Meu orçamento',{transactions},{budgets});
  expect(answer).toMatch(/700,00.*300,00.*3 dos 3/);
  const market = await ask('Quanto posso gastar no mercado?',{transactions},{budgets,lists});
  expect(market).toContain('360,00');
  expect(market).toContain('700,00');
  expect(market).not.toContain('740,00');
});

it('explica o dia do primeiro saldo negativo com a mesma distribuição da Timeline',async()=>{
  const transactions = Array.from({length:12}, (_,i) =>
    tx(new Date(Date.UTC(2026,11,9 - 7*i)).toISOString().slice(0,10),70,'Mercado'));
  const result = await ask('Vai faltar dinheiro?', {transactions,tasks:[],cards:[],cash:cents(40),invoices:cents(0)});
  expect(result).toContain('16/12/2026');
  expect(result).toContain('dia da semana');
});

it('pausa data de risco quando a receita de hoje ainda não entrou no caixa', async () => {
  const transactions = Array.from({length:12}, (_,i) =>
    tx(new Date(Date.UTC(2026,11,9 - 7*i)).toISOString().slice(0,10),70,'Mercado'));
  const income = {id:'income',active:true,type:'entrada' as const,description:'Receita',dueDay:15,category:'Salário',value:100};
  const data = {transactions,cards:[],bills:[],cash:cents(40),invoices:cents(0)};
  expect(await ask('Vai faltar dinheiro?', {...data,tasks:[income]})).toContain('projeção está pausada');
  expect(await ask('Vai faltar dinheiro?', {...data,tasks:[{...income,lastExecutedMonth:'2026-12'}]})).toContain('Timeline');
  expect(await ask('Vai faltar dinheiro?', {...data,tasks:[{...income,dueDay:16}]})).toContain('Timeline');
});

it.each(['review', 'loading', 'unavailable'] as const)(
  'QA-01: pausa a previsão quando a conferência de compromissos está %s', async (commitmentsIssue) => {
    const transactions = Array.from({length:12}, (_,i) =>
      tx(new Date(Date.UTC(2026,11,9 - 7*i)).toISOString().slice(0,10),70,'Mercado'));
    transactions.push({ ...tx(today,200,'Internet fictícia'), id:'possible-payment' });
    const pending = mapBill({ kind:'conta',ref_id:'fixed',month:'2026-12',description:'Internet fictícia',
      amount_cents:20000,due_date:'2026-12-17',status:'a_vencer' });
    const data = {transactions, cards:[], bills:[pending], cash:cents(40), invoices:cents(0),
      tasks:[{id:'fixed',description:'Internet fictícia',type:'saida' as const,category:'Moradia',active:true,dueDay:17,value:200}]};
    // App omite a margem numérica, mas mantém a causa de indisponibilidade.
    const result = await ask('Vai faltar dinheiro?', { ...data, commitmentsIssue }, {}, { power:null });
    expect(result).toContain('projeção está pausada');
    expect(result).not.toMatch(/Timeline estima caixa negativo em|Timeline não sinaliza caixa negativo/);
    expect(await ask('Vai faltar dinheiro?', data, {}, { power:null })).toContain('16/12/2026');
    expect(await ask('Meu patrimônio líquido', { ...data, commitmentsIssue })).toContain('Patrimônio líquido');
  },
);
