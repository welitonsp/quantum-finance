# QPI-02 — Memória de classificação das NFC-e

## Escopo
- A classificação manual revisada em uma NFC-e é aplicada novamente apenas por correspondência exata da descrição normalizada.
- Com emitente e código fiscal disponíveis, o padrão é escopo específico (emitente + código + descrição). O titular pode escolher o escopo geral por descrição exata, que vincula unicamente a **família e categoria**, jamais um SKU ou preço.
- Alias específico tem precedência; o geral pode ser aplicado a observações históricas sem emitente/código. Não inferir o específico a partir do histórico de preços que não possui tais metadados.
- A revisão fiscal, o painel de famílias e o painel de memória exibem a confirmação e permitem reversão. A gravação do preço é independente, não é automática e mantém descrição, valores, embalagem, GTIN e código fiscal.

## Persistência e segurança
- `shopping_product_alias_events`: eventos confirm/revert append-only, titular server-side por auth.uid(), timestamps/IDs do servidor, FK em cascata após exclusão de conta, RLS de titular e MFA. Unique (user_id,request_id) e confirmação de replay por igualdade de payload.
- `shopping_product_aliases_current`: view security_invoker, último evento por escopo/descrição, filtrando reversões **depois** de determinar o último registro. Nenhuma fusão física nem edição de históricos.
- Cliente lê os aliases em blocos de 1.000 (ordem estável por data e id), até 10.000, com verificação de contagem completa. Contagem que muda entre blocos, id repetido, leitura truncada ou indisponível deixam a memória sem aplicar aliases; antes, acima de 1.000 a memória nunca ficava pronta. Nenhum dado da memória vai à IA externa. Exportação LGPD inclui eventos.
- Reversão é outro evento; reimportar não recria automaticamente a classificação. Uma confirmação geral independente ainda pode valer após reverter a específica.
- Feature flag `VITE_ENABLE_PRODUCT_ALIAS_MEMORY=true`, desligada até homologação SQL/MFA e aplicação autorizada da migration. Nenhum segredo novo, serviço pago, migration aplicada ou documento real neste PR.

## Testes e critérios
- Correção reusada somente quando o texto normalizado e escopo coincidem; C/D não se tornam mesma identidade por aproximação.
- Precedência por emitente/código; família comum não une preço de 1kg/5kg.
- Gravação exclusivamente após clique de confirmação; reenvio incerto usa request_id e payload idênticos.
- DB: isolamento de usuários, acesso anon negado, MFA, payload inválido, timestamp/titular não forjáveis, eventos imutáveis, reversão sem ressurreição e cascata LGPD.

## Próxima fase NFC-e
Persistir nota e itens em ledger fiscal atômico por chave + índice do item, impedindo reimportação duplicada mesmo quando não existem tributos. Registrar total efetivamente pago e descontos declarados separados dos preços brutos, identificar origem do valor, evitar duplicar despesas já existentes e reconciliar com o sistema financeiro. Esta fase **não** implementa o ledger fiscal nem ativa busca automática por chave, ainda dependente de fonte oficial autorizada.
