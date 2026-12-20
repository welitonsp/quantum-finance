import { useEffect, useState } from 'react';
import type { PaymentRow, ReceiptCheck } from './tax/receiptCheck';
import { repeatedReceiptIssue } from './tax/familyReconciliation';

export function useReceiptChecks(rows: PaymentRow[], uid: string) {
  const [receiptsNeedingItemization, setReceiptsNeedingItemization] = useState<ReadonlySet<string>>(new Set());
  const [reading, setReading] = useState(false);
  const [checks, setChecks] = useState(new Map<string, ReceiptCheck>());
  const [previous, setPrevious] = useState(rows);
  if (previous !== rows) {
    setPrevious(rows);
    setChecks(new Map());
    setReading(false);
  }
  const eligible = (r: PaymentRow) => r.receipt && !r.reversal && !r.duplicate && r.kind && r.amount;
  const count = rows.filter(eligible).length;
  useEffect(() => {
    if (!reading) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function run() {
      const output = new Map<string, ReceiptCheck>();
      for (const row of rows.filter(eligible)) {
        if (signal.aborted) return;
        const manual = (message: string): ReceiptCheck => ({ name: null, date: null, amount: null, issues: [message] });
        try {
          const check = row.sharedReceipt ? manual(repeatedReceiptIssue)
            : await (await import('./tax/readReceipt')).readReceipt(row, uid, signal);
          output.set(row.id, check);
          const { receipt } = row;
          if (!signal.aborted && check.needsItemization && receipt) {
            setReceiptsNeedingItemization(current => current.has(receipt) ? current : new Set(current).add(receipt));
          }
        } catch {
          output.set(row.id, manual('Não foi possível ler o anexo. Abra o comprovante para conferir.'));
        }
        if (!signal.aborted) setChecks(new Map(output));
      }
      if (!signal.aborted) setReading(false);
    }
    void run();
    return () => controller.abort();
  }, [reading, rows, uid]);
  return { reading, count, checks, receiptsNeedingItemization, toggle: () => {
    if (!reading) setChecks(new Map());
    setReading(!reading);
  } };
}
