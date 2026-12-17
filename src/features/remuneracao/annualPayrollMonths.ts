import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';

// Converte a ficha anual conferida em uma folha por competência, no mesmo
// formato do contracheque mensal, para reaproveitar o salvamento existente.
// Meses sem nenhuma rubrica ficam de fora; o servidor recusa folha vazia.
export function annualPayrollMonths(payroll: AnnualPayroll): RhnetPreview[] {
  if (!/^20\d{2}$/.test(payroll.year)) return [];
  return payroll.months.flatMap((month, i) => {
    const items = payroll.rubrics.flatMap(r => {
      const cents = r.months[i];
      return cents === null || cents === undefined || cents <= 0 ? [] : [{
        code: r.code, description: r.description, quantity: null, cents: cents as Centavos, nature: r.nature,
      }];
    });
    if (!items.length) return [];
    const sum = (nature: 'Provento' | 'Desconto') =>
      items.reduce((acc, item) => acc + (item.nature === nature ? item.cents : 0), 0);
    // A ficha já fecha por mês; confira de novo antes de entregar ao salvamento.
    if (sum('Provento') !== month.gross || sum('Desconto') !== month.discounts ||
      month.gross - month.discounts !== month.net || month.net < 0) return [];
    return [{
      reference: `${payroll.year}-${String(i + 1).padStart(2, '0')}`,
      gross: month.gross, discounts: month.discounts, net: month.net, items,
    }];
  });
}
