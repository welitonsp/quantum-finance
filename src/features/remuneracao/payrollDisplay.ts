import { fromCentavos, type Centavos } from '../../shared/types/money';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatPayrollMoney = (value: Centavos) => brl.format(fromCentavos(value));

export const monthLabel = (reference: string) => reference.split('-').reverse().join('/');
