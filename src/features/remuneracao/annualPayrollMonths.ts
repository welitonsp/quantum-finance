import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';

export type SkippedAnnualMonth = Readonly<{
  reference: string;
  /** not_released: ficha diz "não liberado"; reversal: há estorno (valor negativo); mismatch: totais não fecham. */
  reason: 'not_released' | 'reversal' | 'mismatch';
}>;

// Converte a ficha anual conferida em uma folha por competência, no mesmo
// formato do contracheque mensal, para reaproveitar o salvamento existente.
// Meses sem nenhuma rubrica ficam de fora; o servidor recusa folha vazia.
// Meses com valores que não podem ser salvos voltam em `skipped`, com o motivo,
// para a tela dizer quais ficaram de fora (auditoria 17/12).
export function planAnnualPayrollMonths(payroll: AnnualPayroll): { months: RhnetPreview[]; skipped: SkippedAnnualMonth[] } {
  const months: RhnetPreview[] = [];
  const skipped: SkippedAnnualMonth[] = [];
  if (!/^20\d{2}$/.test(payroll.year)) return { months, skipped };
  payroll.months.forEach((month, i) => {
    const reference = `${payroll.year}-${String(i + 1).padStart(2, '0')}`;
    const values = payroll.rubrics.map(r => r.months[i]).filter((v): v is Centavos => v !== null && v !== undefined);
    if (!values.some(v => v !== 0)) return;
    // Pagamento ainda não liberado: a folha pode mudar; salva-se depois, pelo contracheque ou pela ficha nova.
    if (month.payment === 'não liberado') { skipped.push({ reference, reason: 'not_released' }); return; }
    // Estorno: o histórico guarda só valores positivos, então o mês fica para o contracheque mensal.
    if (values.some(v => v < 0)) { skipped.push({ reference, reason: 'reversal' }); return; }
    const items = payroll.rubrics.flatMap(r => {
      const cents = r.months[i];
      return cents === null || cents === undefined || cents <= 0 ? [] : [{
        code: r.code, description: r.description, quantity: null, cents: cents as Centavos, nature: r.nature,
      }];
    });
    const sum = (nature: 'Provento' | 'Desconto') =>
      items.reduce((acc, item) => acc + (item.nature === nature ? item.cents : 0), 0);
    // A ficha já fecha por mês; confira de novo antes de entregar ao salvamento.
    if (!items.length || sum('Provento') !== month.gross || sum('Desconto') !== month.discounts ||
      month.gross - month.discounts !== month.net || month.net < 0) {
      skipped.push({ reference, reason: 'mismatch' });
      return;
    }
    months.push({ reference, gross: month.gross, discounts: month.discounts, net: month.net, items });
  });
  return { months, skipped };
}

export function annualPayrollMonths(payroll: AnnualPayroll): RhnetPreview[] {
  return planAnnualPayrollMonths(payroll).months;
}
