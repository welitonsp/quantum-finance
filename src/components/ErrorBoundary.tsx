import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import { isChunkLoadError, reloadOnceForChunkError } from '../shared/lib/chunkReload';

interface ErrorBoundaryProps {
  /** Nome da feature; quando presente, o heading vira "Anomalia em {label}". */
  label?: string;
  /**
   * Quando muda (e o boundary está em erro), reseta o estado automaticamente.
   * Usado com `currentPage` para que a navegação recupere o app após um crash.
   */
  resetKey?: unknown;
}

interface ErrorBoundaryState {
  hasError: boolean;
  /** Falha ao baixar um módulo (app atualizado enquanto a aba estava aberta). */
  isChunkError: boolean;
}

export class ErrorBoundary extends React.Component<
  React.PropsWithChildren<ErrorBoundaryProps>,
  ErrorBoundaryState
> {
  constructor(props: React.PropsWithChildren<ErrorBoundaryProps>) {
    super(props);
    this.state = { hasError: false, isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { hasError: true, isChunkError: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error) {
    logSanitizedFirebaseError('app_error_boundary', error);
    // "Reiniciar Módulo" não resolve: o React.lazy guarda a falha do import.
    // Só recarregar a página traz os arquivos da versão nova.
    if (isChunkLoadError(error)) reloadOnceForChunkError();
  }

  componentDidUpdate(prevProps: React.PropsWithChildren<ErrorBoundaryProps>) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  render() {
    if (this.state.hasError && this.state.isChunkError) {
      return (
        <div role="alert" className="p-8 m-4 bg-quantum-card/80 border border-quantum-accent/30 rounded-3xl flex flex-col items-center justify-center text-center backdrop-blur-md">
          <RefreshCw className="w-12 h-12 text-quantum-accent mb-4" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-quantum-fg mb-2">O app foi atualizado</h2>
          <p className="text-sm text-quantum-fgMuted mb-4">Recarregue para abrir {this.props.label ?? 'esta tela'} na versão nova.</p>
          <button
            onClick={() => window.location.reload()}
            className="min-h-[44px] px-6 py-3 bg-quantum-accent hover:bg-quantum-accent text-[var(--q-on-accent)] rounded-xl text-sm font-semibold transition-colors"
          >
            Atualizar app
          </button>
        </div>
      );
    }
    if (this.state.hasError) {
      const heading = this.props.label ? `Anomalia em ${this.props.label}` : 'Anomalia Detectada';
      return (
        <div className="p-8 m-4 bg-quantum-card/80 border border-red-500/30 rounded-3xl flex flex-col items-center justify-center text-center backdrop-blur-md">
          <AlertTriangle className="w-16 h-16 text-red-500 mb-4 animate-pulse" />
          <h2 className="text-xl font-semibold text-quantum-fg mb-2">{heading}</h2>
          <button
            onClick={() => this.setState({ hasError: false, isChunkError: false })}
            className="px-6 py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl text-sm font-semibold transition-colors shadow-lg shadow-red-500/20"
          >
            Reiniciar Módulo
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
