import { formatBRL } from '../../../shared/types/money';
import type { ReceiptSummary } from '../hooks/useReceiptLedgerHistory';

export default function NfceReceiptLedgerPanel({ receipts, loading, error }: {
  receipts: readonly ReceiptSummary[]; loading: boolean; error: Error | null;
}) {
  return (
    <section aria-label="Notas fiscais registradas" className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3">
      <h2 className="font-semibold text-sm text-quantum-fg">Notas fiscais registradas</h2>
      <p className="text-xs text-quantum-muted">Documentos do novo registro fiscal, até 100 mais recentes. Valores fiscais não são lançamentos bancários e não devem ser somados novamente às despesas do sistema.</p>
      {loading && <p className="text-xs text-quantum-muted">Carregando notas fiscais…</p>}
      {error && <p className="text-xs text-quantum-muted">Não foi possível carregar as notas.</p>}
      {!loading && !error && receipts.length === 0 && <p className="text-xs text-quantum-muted">Nenhuma nota no novo registro fiscal.</p>}
      {!loading && !error && receipts.length > 0 && (
        <ul className="divide-y divide-quantum-border max-h-72 overflow-y-auto">
          {receipts.map(receipt => (
            <li key={receipt.id} className="py-2 space-y-1">
              <div className="flex justify-between gap-2">
                <p className="text-sm font-medium text-quantum-fg">{receipt.issuer}</p>
                <p className="font-mono text-sm text-quantum-fg">{formatBRL(receipt.totalCents)}</p>
              </div>
              <p className="text-xs text-quantum-muted">{receipt.issuedOn ? receipt.issuedOn.split('-').reverse().join('/') : 'Emissão não informada'} · {receipt.itemCount} itens</p>
              {receipt.declaredDiscountCents !== null && <p className="text-xs text-quantum-muted">Desconto declarado: {formatBRL(receipt.declaredDiscountCents)}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
