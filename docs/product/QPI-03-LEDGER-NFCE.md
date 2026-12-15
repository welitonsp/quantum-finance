# QPI-03 — Ledger de importação NFC-e por chave e item

## Objetivo
Fechar a duplicidade de futuras importações: o fluxo antigo registra tributos (quando presentes) e preços separados, sem vínculo fiscal das observações. A nova RPC registra cabeçalho, linhas originais, seleção de preços e tributos em uma transação, com unicidade por titular/chave e por linha, sem criar despesa bancária.

- A nota mantém valor efetivo, soma das linhas, desconto declarado quando presente, data de emissão ou ausência explícita e a fonte (XML/HTML/PDF). Descrições, unidades, quantidades, valores fiscais e códigos não são alterados ao editar a leitura.
- Seleção confirmada e preços ajustados são separados dos dados fiscais. Indices permanecem fixos; repetir o documento importa apenas linhas ainda não registradas. A mesma chave lida por outra fonte (HTML, XML ou PDF) não é conflito: confere total, soma, número de linhas, valor de cada linha e data quando as duas leituras a trazem, preserva a leitura fiscal gravada primeiro e só registra as linhas que faltam. Se esses valores diferem, bloqueia e exige conferência. Nenhuma fusão de marcas, variantes ou SKUs.
- Reusa `record_price_observation` e limite existente; falha de qualquer registro aborta toda a operação. Resposta perdida pode ser reenviada sem repetir preços.
- Nota legada com tributos e sem ledger é sinalizada para conferência; notas antigas sem vínculo fiscal **não podem** ter preços deduplicados de maneira confiável. Não fazer backfill heurístico.
- RPC pública invoker chama escritor privado com JWT/MFA e lock por usuário/chave; RLS select-only nas tabelas, insumos validados, limites, FKs e exportação/exclusão LGPD. Nenhuma consulta à SEFAZ, IA externa, documento bruto ou CPF.
- Painel mostra as últimas 100 notas do novo ledger, total efetivo e desconto; não é despesa adicional e não altera saldo, orçamento ou lançamentos.
- A flag `VITE_ENABLE_NFCE_LEDGER=true` permanece desligada até migration aditiva autorizada, CI e homologação integral. Não ativa automaticamente a IA ou funcionalidades externas.

## Critérios
Testes de chave/valores, documento completo, seleção parcial, repetição, conflito fiscal, rollback de nota/itens/preços/tributos, isolamento/MFA, proteção das notas legadas e regressão do app. Próximas análises de despesas por categoria devem usar ledger e conciliação de origem, não somar preços ou duplicar despesas bancárias.
