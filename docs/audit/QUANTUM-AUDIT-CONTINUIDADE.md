# Continuidade da auditoria Quantum Finance

Verificação em 5 de dezembro de 2026. Baseline e ponta verificada da `main` em `f5cd770c6dc1bdde5af29c040eae94d21d27d660`.

## Evidência recuperada e cobertura

A consolidação anterior recuperada contém o inventário por área, 13 causas-raiz, referências iniciais e critérios de aceitação. O handoff informa 39 migrations examinadas, 387 apontamentos e 89 pacotes preliminares. A consolidação recuperada registra 345 referências preliminares. Falta o ledger individual para reconciliar as versões, validar e deduplicar os apontamentos. O endereço da conversa anterior ainda não foi fornecido.

A [matriz de cobertura](quantum-audit-coverage.csv) contém os 755 caminhos com os hashes dos blobs do baseline. Os status refletem a cobertura evidenciada por arquivo neste registro. O inventário inclui 39 migrations e 23 arquivos de testes e suporte SQL. Os registros de leitura detalhada devem incluir intervalos, evidência, item do backlog e teste, quando aplicável.

## Estado verificado

| Item | Estado | Evidência pendente |
|---|---|---|
| [#669](https://github.com/welitonsp/quantum-finance/pull/669) MFA obrigatório na interface | Aberto. CI e Security aprovados na ponta `37aab1e`. | Fluxo completo com Auth local e política do banco para contas sem fator. |
| [#671](https://github.com/welitonsp/quantum-finance/pull/671) proteção de RPCs | Rascunho. CI, Security e Supabase SQL aprovados em `ad8757e`. | SQL usa autenticação simulada. Validar TOTP, sessões AAL1/AAL2, isolamento e contrato de erro via HTTP em stack isolada. Revalidar após atualização da base. |
| [#685](https://github.com/welitonsp/quantum-finance/pull/685) adaptador de caixa | Rascunho empilhado no #683. Consulta de workflows por SHA não retornou execuções. | Validar a base, contrato e cobertura das fontes antes de integrar. |
| [#689](https://github.com/welitonsp/quantum-finance/pull/689) conferência manual | Aberto. CI, Security e Supabase local aprovados em `27af1dd`. | Revisar o escopo local e confirmar o comportamento com atualização de dados em stack isolada. |
| [#690](https://github.com/welitonsp/quantum-finance/pull/690) totais incompletos | Rascunho. Security aprovado em `95ac96a`. Suíte local com 2.771 testes aprovados e 227 ignorados. Typecheck, lint e build aprovados. | Verificar o [CI](https://github.com/welitonsp/quantum-finance/actions/runs/47579069415) e sinalizar a qualidade do fallback. |
| [Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/4VBeqnwCa4GuTmE9KC4fjfD2sG4Z) | Deployment de produção mais recente READY no baseline. | A consulta verificou metadados do deployment. |
| Supabase | Projeto quantum-finance ACTIVE_HEALTHY, PostgreSQL 17, região São Paulo. 31 registros de migration. | Comparar objetos e permissões por definição. O teste SQL do #671 roda em PostgreSQL 16. |

A [comparação de migrations](quantum-audit-migrations.csv) registra 31 correspondências por nome com versões diferentes e oito nomes presentes apenas no Git. Entre os oito estão `transferencia_datada` e `excluir_lancamentos_periodo`. Verificar as definições efetivas das funções, gatilhos e permissões antes de concluir equivalência ou ausência em produção. A comparação foi somente leitura.

## Backlog por causa-raiz

| Item | Prioridade | Critério para concluir |
|---|---|---|
| C01 MFA e autorização RPC | P0 | Auth local com TOTP, AAL1/AAL2, isolamento e respostas HTTP. |
| C02 Migrations e produção | P0 | Comparar objetos, grants e políticas. Testar upgrade e recuperação isolados. |
| C03 Transferências e exclusões | P0 | Conservar saldo em centavos com datas futuras, exclusão e reversão. |
| C04 Totais e motor financeiro | P0 | Distinguir confirmado, parcial e indisponível em cada fonte. |
| C05 Faturas e pagamentos | P0 | Validar vencimento, atraso, pagamento e estorno. |
| C07 Idempotência e atomicidade | P0 | Repetição e concorrência com efeito único. Rejeitar payload divergente. |
| C04/C06 Conferência bancária, importação e conciliação | P0 | Cobertura explícita, origem e conta identificadas e totais conferidos. |
| C08 Grupos | P0 | Preservar obrigações compartilhadas ao excluir um usuário. |
| C09 CI e recuperação | P0 | Integração Supabase e restauração sintética demonstradas. |
| C11 IA e cadeia de suprimentos | P1 | Validar contexto, limites, dependências e ausência de segredos no build. |
| C10 Privacidade e sessões | P1 | Remover dados de sessão anterior no logout ou troca de conta. |
| C12 Paginação e Realtime | P1 | Cursor estável, cancelamento e concorrência verificados. |
| C13 Legado Firebase | P2 | Demonstrar paridade antes de desativar serviços. |

Próxima validação de segurança é executar o fluxo Auth/RPC do #671 em stack Supabase isolada, com usuários sintéticos. O C04 pode avançar em paralelo no #690. Em C03/C07, a função `create_transfer` no baseline recupera uma transferência anterior pela chave e pelo tipo. A equivalência do conteúdo precisa ser testada antes de alterar o contrato de repetição.

Mudanças passam por branch isolada e testes sintéticos. Merge exige autorização aplicável. Nenhuma migration em produção, contratação de serviços ou uso de dados financeiros reais.

## Atualização após a primeira homologação

- [#689](https://github.com/welitonsp/quantum-finance/pull/689) integrado em `fdd8f83`. [Deployment READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/2FUHmh8XCjV9CGm7SCfGQY9naXkS).
- [#690](https://github.com/welitonsp/quantum-finance/pull/690) integrado em `995130d`. O painel sinaliza entradas e saídas mensais parciais e oculta valores indisponíveis. [Deployment READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/AL7YzDnj7PMxnxzCWQRuqgBjukcT).
- [#692](https://github.com/welitonsp/quantum-finance/pull/692) e [#693](https://github.com/welitonsp/quantum-finance/pull/693) integrados somente à branch do #671. O CI validou Auth real, TOTP, recusa AAL1, transferência AAL2, isolamento do saldo e as recusas HTTP por MFA e consentimento da Edge Function. O #671 segue em rascunho até validar o restante da matriz de RPCs e a base atual.
- Em leitura dos catálogos do Supabase, foram observadas as assinaturas de `cash_position`, `create_transfer`, `execute_agent_action`, `delete_my_account` e `delete_my_transactions`. O gatilho e a função específicos de transferência do baseline não apareceram sob os nomes esperados. As constraints de tamanho para os nomes de conta/cartão e a pergunta de IA correspondem ao Git. O índice redundante não apareceu e não foram observados grants de mutação na linha do tempo para o papel autenticado. A equivalência semântica dos demais objetos segue em análise.
- Os trechos recuperados do histórico confirmam que 387 era uma contagem preliminar. O ledger individual dos achados segue pendente.
