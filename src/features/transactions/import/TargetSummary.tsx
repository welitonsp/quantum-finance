import type { OFXStatementBalance } from '../../../shared/lib/ofxStatementBalance';
import { formatBRL } from '../../../shared/types/money';

interface Props {
  targetName: string;
  isCard: boolean;
  /** Pagamentos da própria fatura que ficaram fora da importação no cartão. */
  skippedPayments: number;
  /** Saldo impresso no extrato; nulo quando não há ajuste a oferecer ou explicar. */
  balance: OFXStatementBalance | null;
  balanceState: 'before' | 'future' | 'offer' | 'incomplete';
  hasRows: boolean;
  confirmBalance: boolean;
  onConfirmBalanceChange: (confirmed: boolean) => void;
}

/** Para onde o arquivo vai e o que acontece com o saldo da conta. */
export function TargetSummary({
  targetName, isCard, skippedPayments, balance, balanceState, hasRows, confirmBalance, onConfirmBalanceChange,
}: Props) {
  return (
    <div className="mb-4 p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
      <p className="text-xs text-quantum-fgMuted">
        {isCard ? 'Cartão' : 'Conta do extrato'}: <strong className="text-quantum-fg">{targetName}</strong>
      </p>
      {isCard && skippedPayments > 0 && (
        <p className="text-xs text-quantum-fgMuted">
          {skippedPayments === 1
            ? '1 pagamento da fatura ficou de fora, porque já está no extrato da conta.'
            : `${skippedPayments} pagamentos da fatura ficaram de fora, porque já estão no extrato da conta.`}
        </p>
      )}
      {balance && !isCard && (
        balanceState === 'before' ? (
          <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque a data do saldo é anterior ao primeiro lançamento do arquivo.</p>
        ) : balanceState === 'future' ? (
          <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque a data do saldo do extrato está no futuro.</p>
        ) : balanceState === 'offer' ? (
          <div className="space-y-1 text-xs text-quantum-fgMuted">
            {hasRows ? (
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={confirmBalance} onChange={e => onConfirmBalanceChange(e.target.checked)} />
                <span>Ajustar saldo para {formatBRL(balance.cents)} em {balance.date.split('-').reverse().join('/')}, se todos os lançamentos forem confirmados.</span>
              </label>
            ) : (
              <p>Saldo no extrato: {formatBRL(balance.cents)} em {balance.date.split('-').reverse().join('/')}.</p>
            )}
            <p>O ajuste também pode vincular à conta lançamentos OFX sem conta no mesmo período.</p>
          </div>
        ) : (
          <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque nem todos os lançamentos do extrato estão confirmados.</p>
        )
      )}
    </div>
  );
}
