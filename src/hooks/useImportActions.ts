import { useCallback } from 'react';
import toast from 'react-hot-toast';
import { toCentavos } from '../shared/types/money';
import type { Transaction, ImportResult } from '../shared/types/transaction';
import { FirestoreService } from '../shared/services/FirestoreService';
import type { AppUser } from '../shared/auth/appUser';
import {
  getUserFriendlyErrorMessage,
  logSanitizedFirebaseError,
} from '../shared/lib/firebaseErrorHandling';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Resumo da gravação para o usuário: quantas entraram, quantas já existiam
 * (deduplicadas na gravação por import_hash/FITID) e quantas eram inválidas.
 */
export function importResultMessage({ added, duplicates, invalid, conflicts = 0 }: ImportResult): string {
  const parts: string[] = [];
  if (added > 0) {
    parts.push(`${plural(added, 'transação adicionada', 'transações adicionadas')} ao cofre.`);
  } else if (duplicates > 0) {
    parts.push('Nenhuma transação nova.');
  } else {
    parts.push('0 transações adicionadas ao cofre.');
  }
  if (duplicates > 0) {
    parts.push(`${plural(duplicates, 'já existia e não foi gravada', 'já existiam e não foram gravadas')} de novo.`);
  }
  if (invalid > 0) {
    parts.push(`${plural(invalid, 'linha inválida ignorada', 'linhas inválidas ignoradas')}.`);
  }
  if (conflicts > 0) {
    parts.push(`${plural(conflicts, 'lançamento tem', 'lançamentos têm')} o mesmo identificador do banco de um já gravado, mas com outra data, e não ${conflicts === 1 ? 'foi gravado' : 'foram gravados'}. Confira no extrato.`);
  }
  return parts.join(' ');
}

export interface ImportOptions {
  /** Sem avisos na tela: quem chama mostra o resultado (importação em lote). */
  quiet?: boolean;
}

interface UseImportActionsReturn {
  handleImport: (parsedData: Partial<Transaction>[], options?: ImportOptions) => Promise<ImportResult | undefined>;
}

export function useImportActions(
  user: AppUser | null,
): UseImportActionsReturn {
  const uid = user?.uid;

  const handleImport = useCallback(async (parsedData: Partial<Transaction>[], { quiet = false }: ImportOptions = {}): Promise<ImportResult | undefined> => {
    if (!uid || !parsedData.length) {
      toast.error('Arquivo vazio ou dados corrompidos.');
      return;
    }

    const toastId = quiet ? undefined : toast.loading('Sincronizando com o Cofre…');

    try {
      // Converte legado controlado para centavos antes de delegar ao LedgerService.
      const withCentavos = parsedData.map(tx => ({
        ...tx,
        value_cents: tx.value_cents ?? toCentavos(tx.value ?? 0),
        schemaVersion: tx.schemaVersion ?? 2,
      }));
      const result = await FirestoreService.saveAllTransactions(uid, withCentavos);

      if (toastId === undefined) return result;
      const message = importResultMessage(result);
      if (result.added > 0) {
        toast.success(message, { id: toastId, duration: result.conflicts ? 10000 : result.duplicates > 0 ? 6000 : 4000 });
      } else {
        // Nada gravado: aviso neutro e mais demorado, para não parecer que falhou calado.
        toast(message, { id: toastId, icon: '🛡️', duration: 8000 });
      }

      return result;
    } catch (error) {
      logSanitizedFirebaseError('transaction_import', error);
      if (toastId !== undefined) toast.error(getUserFriendlyErrorMessage(error, 'transaction_import'), { id: toastId });
    }
  }, [uid]);

  return { handleImport };
}
