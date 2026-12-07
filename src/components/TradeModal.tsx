import { useState, useEffect, useRef, useId } from 'react';
import { X, TrendingUp, Info } from 'lucide-react';
import toast from 'react-hot-toast';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  assetSymbol?: string;
}

export default function TradeModal({ isOpen, onClose, assetSymbol }: Props) {
  const fieldId = useId();
  const quantityRef = useRef<HTMLInputElement>(null);
  const [quantity,    setQuantity]    = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) quantityRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    const numQuantity = Number(quantity);
    if (isNaN(numQuantity) || numQuantity <= 0) {
      toast.error('Informe uma quantidade válida.');
      return;
    }

    setIsSubmitting(true);
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 800));
      toast(`📊 Simulação registrada: Operação de ${quantity} ${assetSymbol ?? ''}`, {
        icon: '🔬',
        style: { background: '#1E2A3F', color: '#fff', border: '1px solid #3b82f6' },
        duration: 5000,
      });
      setQuantity('');
      onClose();
    } catch {
      toast.error('Erro na simulação. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-quantum-card w-full max-w-md rounded-3xl p-6 shadow-2xl border border-quantum-border animate-in zoom-in-95">

        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-semibold text-quantum-fg flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-quantum-accent" />
            Negociar {assetSymbol ?? 'Ativo'}
          </h2>
          <button onClick={onClose} className="p-1.5 bg-quantum-bgSecondary text-quantum-fgMuted rounded-full hover:bg-slate-700 hover:text-quantum-fg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleTrade(e)} className="space-y-5">
          <div>
            <label htmlFor={`${fieldId}-qty`} className="block text-xs font-semibold text-quantum-fgMuted mb-1.5 ml-1">Quantidade Simétrica</label>
            <input
              ref={quantityRef}
              id={`${fieldId}-qty`}
              type="number" step="0.0001" min="0"
              value={quantity} onChange={e => setQuantity(e.target.value)}
              placeholder="Ex: 0.5"
              className="w-full px-4 py-3 bg-quantum-bg border border-quantum-border rounded-xl text-quantum-fg font-mono focus:outline-none focus:border-quantum-accent/30 transition-colors"
            />
          </div>

          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-start gap-2">
            <Info className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
            <p className="text-xs text-amber-200/80 leading-relaxed">
              <strong>Modo de Simulação Ativo.</strong> Nenhuma ordem real será executada no mercado. Isto é apenas um teste de projeção de carteira.
            </p>
          </div>

          <button
            type="submit" disabled={isSubmitting || !quantity}
            className="w-full py-3.5 font-semibold rounded-xl transition-colors shadow-lg bg-quantum-accent text-[var(--q-on-accent)] hover:bg-quantum-accent disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSubmitting ? 'A Processar...' : 'Confirmar Ordem Fictícia'}
          </button>
        </form>
      </div>
    </div>
  );
}
