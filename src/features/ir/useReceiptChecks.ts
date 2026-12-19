import { useEffect, useState } from 'react';
import type { PaymentRow, ReceiptCheck } from './tax/receiptCheck';

export function useReceiptChecks(rows: PaymentRow[], uid: string) {
  const [reading, setReading] = useState(false);
  const [checks, setChecks] = useState(new Map<string, ReceiptCheck>());
  const [previous, setPrevious] = useState(rows);
  if (previous !== rows) {
    setPrevious(rows);
    setChecks(new Map());
    setReading(false);
  }
  const eligible = (r: PaymentRow) => r.receipt?.toLowerCase().endsWith('.pdf') && !r.reversal && !r.duplicate && r.kind && r.amount;
  const count = rows.filter(eligible).length;
  useEffect(() => {
    if (!reading) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function run() {
      const paths = new Set<string>();
      const repeated = new Set<string>();
      for (const { receipt } of rows) {
        if (!receipt) continue;
        if (paths.has(receipt)) repeated.add(receipt);
        paths.add(receipt);
      }
      const output = new Map<string, ReceiptCheck>();
      for (const row of rows.filter(eligible)) {
        if (signal.aborted) return;
        const manual = (message: string) => ({ name: null, date: null, amount: null, issues: [message] });
        try {
          const { readReceipt } = await import('./tax/readReceipt');
          const check = repeated.has(row.receipt!) ? manual('Anexo repetido. Confira as movimentações.') : await readReceipt(row, uid, signal);
          output.set(row.id, check);
        } catch {
          output.set(row.id, manual('Não foi possível ler o PDF. Abra o comprovante para conferir.'));
        }
        if (!signal.aborted) setChecks(new Map(output));
      }
      if (!signal.aborted) setReading(false);
    }
    void run();
    return () => controller.abort();
  }, [reading, rows, uid]);
  return { reading, count, checks, toggle: () => {
    if (!reading) setChecks(new Map());
    setReading(!reading);
  } };
}
