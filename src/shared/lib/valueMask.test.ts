import { afterEach, describe, expect, it } from 'vitest';
import { hideValues, maskMoney, TYPED_ATTR, VALUES_HIDDEN_ATTR } from './valueMask';
import { formatCompactCurrency, formatCurrency } from '../../utils/formatters';

const flush = () => new Promise<void>(resolve => { queueMicrotask(resolve); });
let show: (() => void) | undefined;
afterEach(() => { show?.(); show = undefined; document.body.innerHTML = ''; });

describe('maskMoney', () => {
  it.each([
    [formatCurrency(1234.56), 'R$ ••••'],
    [formatCurrency(-80), '-R$ ••••'],
    [formatCompactCurrency(1500), 'R$ ••••'],
    [formatCompactCurrency(-2_500_000), '-R$ ••••'],
    ['Gasto de R$ 250/dia, de R$ 1.000 no mês', 'Gasto de R$ ••••/dia, de R$ •••• no mês'],
    ['cerca de 2 mil reais', 'cerca de ••••'],
    ['Total 12.345,67 na ficha', 'Total •••• na ficha'],
    ['949.65', '••••'],
  ])('esconde %s', (text, masked) => expect(maskMoney(text)).toBe(masked));

  it.each([
    'Vence em 24/12/2026', '24.12.2026', '12 lançamentos', '1.234 lançamentos', '15,6% da renda', '1,99 % ao mês',
    'Parcela 3/12', '12:30', 'CNPJ 12.345.678/0001-90', 'Valor (R$)', 'Meta em 5 meses', 'Olá',
  ])('mantém %s', text => expect(maskMoney(text)).toBe(text));
});

describe('hideValues', () => {
  it('esconde textos, rótulos e textos partidos em vários nós, e devolve tudo ao mostrar', () => {
    document.body.innerHTML = '<p aria-label="Saldo R$ 10,00" title="R$ 10,00">Saldo R$ 10,00</p><b></b>';
    document.querySelector('b')!.append('de R$ ', '1.234', ' no mês');
    const before = document.body.innerHTML;
    show = hideValues(document.body);
    expect(document.body.hasAttribute(VALUES_HIDDEN_ATTR)).toBe(true);
    expect(document.body.innerHTML).not.toMatch(/10,00|1\.234/);
    expect(document.querySelector('b')!.textContent).toBe('de R$ •••• no mês');
    show();
    expect(document.body.innerHTML).toBe(before);
  });

  it('cobre o que aparece ou muda depois, e mostra o valor mais novo', async () => {
    document.body.innerHTML = '<p>R$ 10,00</p>';
    show = hideValues(document.body);
    const p = document.querySelector('p')!;
    p.firstChild!.nodeValue = 'R$ 20,00';
    p.setAttribute('aria-label', 'R$ 20,00');
    document.body.insertAdjacentHTML('beforeend', '<div role="dialog"><i>R$ 30,00</i></div>');
    await flush();
    expect(document.body.innerHTML).not.toMatch(/\d0,00/);
    show();
    expect(p.textContent).toBe('R$ 20,00');
    expect(p.getAttribute('aria-label')).toBe('R$ 20,00');
    expect(document.querySelector('i')!.textContent).toBe('R$ 30,00');
  });

  it('atualiza só uma parte de um texto partido sem perder o resto', async () => {
    const b = document.body.appendChild(document.createElement('b'));
    b.append('R$ ', '10');
    show = hideValues(document.body);
    b.lastChild!.nodeValue = '25';
    await flush();
    expect(b.textContent).toBe('R$ ••••');
    show();
    expect(b.textContent).toBe('R$ 25');
  });

  it('não altera o valor dos campos e marca só o que a pessoa digitou', () => {
    document.body.innerHTML = '<input inputmode="decimal"><input inputmode="decimal"><textarea>R$ 5,00</textarea>';
    const [a, b] = [...document.querySelectorAll('input')] as [HTMLInputElement, HTMLInputElement];
    a.value = '1500,00';
    a.placeholder = '0,00';
    b.placeholder = '1.500,00';
    show = hideValues(document.body);
    expect([a.placeholder, b.placeholder]).toEqual(['0,00', '••••']);
    b.dispatchEvent(new Event('input', { bubbles: true }));
    expect(a.value).toBe('1500,00');
    expect(document.querySelector('textarea')!.value).toBe('R$ 5,00');
    expect([a.hasAttribute(TYPED_ATTR), b.hasAttribute(TYPED_ATTR)]).toEqual([false, true]);
    show();
    expect(b.hasAttribute(TYPED_ATTR)).toBe(false);
  });
});
