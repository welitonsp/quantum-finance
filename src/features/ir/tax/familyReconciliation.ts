import { isPension, type familyReview } from './familyReview';

type Row = ReturnType<typeof familyReview>[number];
export const repeatedReceiptIssue = 'Anexo repetido. Confira as movimentações.';
export const itemizationIssue = 'Comprovante com itens a separar. O valor integral fica fora da simulação.';
export const excludedCredit = 'Fora desta conferência';

export function canLink(credit: Row, payment: Row) {
  return credit.credit && credit.reversal && !credit.duplicate && credit.amount !== null &&
    payment.date <= credit.date && payment.date.slice(0, 4) === credit.date.slice(0, 4) &&
    credit.kind !== null && credit.kind === payment.kind && !payment.reversal &&
    !payment.duplicate && payment.amount !== null;
}

// Cada crédito tem no máximo um destino. O líquido é apenas para conferência.
export function reconcileFamily(rows: Row[], people: string[], review: ReadonlyMap<string, string>,
  links: ReadonlyMap<string, string>, verified: ReadonlySet<string>, receiptsNeedingItemization?: ReadonlySet<string>) {
  const payments = rows.filter(row => !row.reversal && !row.duplicate && row.amount !== null &&
    (!isPension(row.kind) || review.get(row.id) === 'Titular') &&
    row.kind !== null && people.includes(review.get(row.id) ?? ''));
  const targets = new Map(payments.map(row => [row.id, row]));
  const refunds = new Map<string, number>();
  const unresolved: Row[] = [];
  for (const credit of rows.filter(row => row.reversal)) {
    const id = links.get(credit.id);
    if (id === excludedCredit) continue;
    const target = id && targets.get(id);
    if (!target || !canLink(credit, target)) {
      unresolved.push(credit);
      continue;
    }
    refunds.set(target.id, (refunds.get(target.id) ?? 0) + credit.amount!);
  }
  const items = payments.map(row => {
    const refunded = refunds.get(row.id) ?? 0;
    const receiptIssue = row.sharedReceipt ? repeatedReceiptIssue
      : row.receipt && receiptsNeedingItemization?.has(row.receipt) ? itemizationIssue : null;
    const blockingIssue = receiptIssue ?? (row.inPayroll ? 'Mesmo mês, tipo e valor da folha. Confira antes de ajustar o campo manualmente.'
      : refunded > row.amount! ? 'Reembolso maior que o pagamento. Revise os vínculos.'
      : unresolved.some(c => !c.kind || c.kind === row.kind) ? 'Confira as devoluções pendentes desta categoria.'
      : null);
    const issue = blockingIssue ?? (!verified.has(row.id) ? 'Aguardando conferência do comprovante.' : null);
    return { row, person: review.get(row.id)!, refunded, issue, blockingIssue, net: issue ? null : row.amount! - refunded };
  });
  const groups = people.map(name => {
    const assigned = items.filter(item => item.person === name);
    const sum = (kind: string, net: boolean) => assigned.reduce((total, item) =>
      item.row.kind !== kind ? total : total + (net ? item.net ?? 0 : item.row.amount!), 0);
    return { name, count: assigned.length, pending: assigned.filter(item => item.issue).length,
      health: sum('health', false), education: sum('education', false),
      netHealth: sum('health', true), netEducation: sum('education', true),
      official: sum('officialPension', true), complementary: sum('privatePension', true) };
  }).filter(group => group.count);
  return { payments, groups, items: new Map(items.map(item => [item.row.id, item])), unresolved };
}
