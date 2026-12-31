/**
 * Gravação em blocos que parou no meio: diz quais itens o banco já confirmou,
 * para a tela anunciar o número certo e repetir só o que falta.
 */
export class PartialBatchError extends Error {
  readonly savedIds: readonly string[];
  constructor(message: string, savedIds: readonly string[]) {
    super(message);
    this.name = 'PartialBatchError';
    this.savedIds = savedIds;
  }
}

/** Itens já confirmados pelo banco antes do erro; vazio quando nada entrou. */
export const savedIdsOf = (error: unknown): readonly string[] =>
  (error instanceof PartialBatchError ? error.savedIds : []);
