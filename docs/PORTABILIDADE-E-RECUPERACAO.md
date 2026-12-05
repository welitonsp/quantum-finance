# Exportação de dados e recuperação

Em **Cofre e Governança → Meus Dados (LGPD) → Baixar meus dados**, o
Quantum Finance entrega um JSON de portabilidade. Guarde-o em local privado:
pode conter descrições, saldos e outros dados financeiros.

- `formatVersion` identifica a estrutura do arquivo.
- `unavailableCollections` indica leituras que falharam. Uma lista vazia em
  `collections` só representa ausência de registros se a coleção não estiver
  nessa lista de indisponibilidade.
- Mesmo sem falhas de leitura, o JSON de portabilidade não é um snapshot
  transacional e omite metadados internos. Por exemplo, no Firebase não inclui
  as subcoleções de histórico de cada transação. O app não oferece restauração
  automática desse arquivo.

## Critérios para validar uma recuperação

1. Use uma base isolada e dados fictícios. Nunca teste escrevendo na produção.
2. Inclua contas com saldo inicial, transferências, cartões com compras
   parceladas, faturas pagas e movimentações conciliadas.
3. Recupere primeiro as referências entre contas, cartões e lançamentos. Compare
   IDs, contagens e saldos em centavos por conta e por fatura.
4. Compare duplicidades, registros excluídos e histórico de auditoria.
5. Se faltarem dados ou referências, não trate a recuperação como concluída.
   Use um snapshot do backend em vez de inferir ou reconstruir lançamentos.
