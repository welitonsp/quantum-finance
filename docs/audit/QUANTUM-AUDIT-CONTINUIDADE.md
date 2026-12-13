# Continuidade da auditoria Quantum Finance

Atualizado em 7 de dezembro de 2026. O baseline da auditoria permanece em `f5cd770c6dc1bdde5af29c040eae94d21d27d660`. A base usada para verificar transferências é `3cd55f048743656606a55e24360b4d49ebde079b` (PR #700).

## Evidência recuperada e cobertura

A consolidação anterior recuperada contém o inventário por área, 13 causas-raiz, referências iniciais e critérios de aceitação. O handoff informa 39 migrations examinadas, 387 apontamentos e 89 pacotes preliminares. A consolidação recuperada registra 345 referências preliminares. Falta o ledger individual para reconciliar as versões, validar e deduplicar os apontamentos. O endereço da conversa anterior ainda não foi fornecido.

A [matriz de cobertura](quantum-audit-coverage.csv) contém os 755 caminhos com os hashes dos blobs do baseline. Os status refletem a cobertura evidenciada por arquivo neste registro. O inventário inclui 39 migrations e 23 arquivos de testes e suporte SQL. Os registros de leitura detalhada devem incluir intervalos, evidência, item do backlog e teste, quando aplicável.

## Estado verificado

| Item | Estado | Evidência pendente |
|---|---|---|
| [#669](https://github.com/welitonsp/quantum-finance/pull/669) MFA obrigatório na interface Supabase | Integrado em `7d0ffd3`. Auth local e navegador real validaram inscrição obrigatória, aviso de erro e novo login TOTP; CI, Security, E2E e Vercel passaram. | Verificação de 2026-12-07: o domínio já usa `VITE_AUTH_PROVIDER=supabase`. A interface é obrigatória, mas a função hospedada `mfa_ok()` ainda permite AAL1 antes do enrollment; fechamento fail-closed preparado em `docs/security/MFA_OBRIGATORIO_2026-12-07.md`. |
| [#671](https://github.com/welitonsp/quantum-finance/pull/671) proteção de RPCs | Integrado em `3f6ae20`. Auth real validou TOTP, recusa AAL1, transferência AAL2, isolamento e erros HTTP de MFA/consentimento. | A migration está no Git, mas não foi aplicada ao Supabase hospedado. Exige janela controlada, backup e plano de reversão. |
| [#685](https://github.com/welitonsp/quantum-finance/pull/685) adaptador de caixa | Integrado em `96720f6` após reconstrução limpa sobre a `main`; 16 testes, TypeScript, lint, CI, Security, revisão e Vercel aprovados. | Continua propositalmente desconectado. Falta comprovar saldo liquidado, bloqueios e cobertura por conta antes de alimentar a Home. |
| [#689](https://github.com/welitonsp/quantum-finance/pull/689) conferência manual | Integrado em `fdd8f83`; CI, Security, Supabase local e deployment aprovados. | A conferência é manual e não substitui conciliação bancária canônica. |
| [#690](https://github.com/welitonsp/quantum-finance/pull/690) totais incompletos | Integrado em `995130d`; valores parciais ou indisponíveis não são apresentados como totais completos. | Ampliar a cobertura das fontes; não transformar ausência de dado em zero. |
| [#700](https://github.com/welitonsp/quantum-finance/pull/700) MFA obrigatório no banco | Mesclado em `3cd55f0`. SQL, segurança, CI, MFA e conferência de caixa passaram. A Vercel publicou o frontend desse commit. | O Supabase hospedado mantém a política anterior. A implantação da migration segue pendente. |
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
| C08 Grupos | P0 · bloqueado para correção no banco | Cascata reproduzida em esquema isolado: preservar grupo, histórico e cotas antes de liberar a exclusão com vínculos. |
| C09 CI e recuperação | P0 | Integração Supabase e restauração sintética demonstradas. |
| C11 IA e cadeia de suprimentos | P1 | Validar contexto, limites, dependências e ausência de segredos no build. |
| C10 Privacidade e sessões | P1 | Remover dados de sessão anterior no logout ou troca de conta. |
| C12 Paginação e Realtime | P1 | Cursor estável, cancelamento e concorrência verificados. |
| C13 Legado Firebase | P2 | Demonstrar paridade antes de desativar serviços. |

O domínio oficial usa Supabase. O fluxo Auth/RPC isolado foi homologado. A implantação das migrations de MFA segue pendente conforme o [runbook](../security/MFA_OBRIGATORIO_2026-12-07.md).

### Transferências e idempotência

Em 7 de dezembro, a leitura do catálogo hospedado confirmou que `create_transfer` ainda atualiza `accounts.balance_cents`, que `cash_position` não contabiliza transferências como lançamentos por data e que o gatilho `transactions_guard_transfer` não está instalado. O Git contém a migration `20261203000037_transferencia_datada.sql`, que calcula os dois lados por data e permite excluir e restaurar o lançamento. A verificação hospedada consultou apenas definições e metadados.

Os testes sintéticos cobrem a véspera e o dia da transferência, a reversão dos dois saldos com exclusão, a restauração e duas chamadas concorrentes com a mesma chave e os mesmos dados. Uma repetição após a exclusão deve retornar o ID original e preservar a exclusão.

O [PR #705](https://github.com/welitonsp/quantum-finance/pull/705) preserva a chave e os dados de uma transferência cuja confirmação se perdeu enquanto o formulário continua aberto. O cliente também deve manter essa confirmação pendente quando recebe HTTP 408, HTTP 5xx ou uma resposta de sucesso sem ID. O formulário permite confirmar o mesmo pedido. Ao sair da tela, o aviso orienta conferir Movimentações antes de registrar outra transferência.

O CI ensaia a migration 37 partindo do esquema legado do Git, com contas abertas em datas distintas e transferências anteriores, intermediárias e futuras. A fixture e o ensaio de DDL são revertidos ao final. Em C07, o contrato para uma mesma chave com dados diferentes continua pendente. O código atual retorna o ID da transferência anterior e permite editar o lançamento, por isso comparar a repetição com os campos editáveis seria insuficiente.

**Verificação de continuidade C07/C03.** O [CI do #759](https://github.com/welitonsp/quantum-finance/actions/runs/48229862797/job/148050675891) passou os 10 testes do formulário e os 17 do adaptador Supabase, incluindo repetição com a mesma chave depois de perder a confirmação e nova chave depois de concluir. O teste versionado `rls_saldo_por_conta.sql` também cobre repetição idêntica sem reativar uma transferência excluída e restauração explícita com os dois saldos reaplicados uma única vez; esta revisão leu esse SQL, sem reexecutá-lo no banco. Para dados divergentes, a migration 37 compara o tipo, mas não os parâmetros originais. A aceitação fica pendente de uma decisão de banco: guardar variante canônica imutável da solicitação, manter um único efeito para pedido idêntico, rejeitar alteração de origem/destino, valor em centavos, data ou descrição normalizada e manter edição/exclusão/restauração separadas. Ensaiar concorrência e saldo dos dois lados no ambiente isolado antes de implantar. Nenhuma migration foi preparada ou aplicada.


#### Comparação com o Supabase hospedado

Em 7 de dezembro de 2026, a comparação somente leitura usou o commit `1c694fb0499b6ab62b9a61e1818d69dd23779d67` (PR #701). A base legada foi reconstruída em PostgreSQL 17.12 com as 36 migrations anteriores a `transferencia_datada`. Os 94 itens dessa base coincidiram com o catálogo hospedado. A única diferença no recorte foi a função adicional `delete_my_transactions(date,date)`, cuja definição e permissões coincidiram com a migration 38 do Git, embora ela não conste por nome no histórico hospedado.

Com a função adicional instalada na base legada isolada, os 95 itens coincidiram. A comparação usou hashes de metadados ordenados por nome.

| Recorte de catálogo | Itens coincidentes |
|---|---:|
| Colunas e defaults de contas e transações | 36 |
| Constraints de contas e transações | 28 |
| Funções de transferência, saldo, extrato, MFA e exclusão | 7 |
| Políticas de acesso das duas tabelas | 9 |
| Configuração de RLS das duas tabelas | 2 |
| Gatilhos e corpos normalizados das funções de gatilho | 8 |
| Índices únicos das duas tabelas | 5 |

O ensaio `upgrade_transferencia_datada.sql` passou em PostgreSQL 17.12 tanto na base legada original quanto com a migration 38 já presente. O teste `rls_saldo_por_conta.sql` também passou após as migrations 37 e 38 em ambiente isolado. O catálogo hospedado mantém o fluxo de transferência imediata e o registro hospedado contém 31 migrations.

Essa equivalência cobre os metadados selecionados, com comparação de tipos, defaults, restrições, RLS, índices, gatilhos e, para as funções listadas, corpo normalizado, assinatura, parâmetros de execução e acesso de `anon`/`authenticated`. A leitura do catálogo não verifica a origem ou a composição dos saldos existentes. Antes de uma eventual implantação em C02/C03, reconciliar o histórico com o catálogo, ensaiar backup e restauração e definir como validar os saldos de abertura que serão recalculados pela migration 37. O ajuste em lote depende de execução única. Nenhuma migration foi aplicada em produção.

#### Reconciliação do histórico e ensaio de restauração

Inventário em 7 de dezembro de 2026. Dos 41 arquivos de migration no Git e 31 registros hospedados, 31 nomes coincidem, todos com versões diferentes, e 10 nomes aparecem apenas no Git. A correspondência por nome não prova que todos os comandos executados foram iguais. Na verificação dos 10 nomes sem registro, o catálogo mostrou a seguinte situação.

| Migration no Git | Evidência no catálogo hospedado |
|---|---|
| 05 · Índice redundante de cartão | O índice está ausente, como previsto. |
| 08 · Nome de conta e cartão | As duas restrições aceitam de 1 a 100 caracteres após trim. |
| 14 · Quantidade com vírgula | A função hospedada coincide com a definição legada efetiva após a migration 16, que substituiu a 14. |
| 17 · Pergunta de IA | A restrição aceita até 2.000 caracteres. |
| 19 · Linha do tempo somente leitura | O papel autenticado não tem privilégios de mutação. |
| 20 · Exclusão da conta | A função hospedada coincide com a definição legada efetiva da migration 34, que substituiu a 20. |
| 37 · Transferência datada | A RPC ainda altera o saldo imediatamente e o gatilho do modelo datado está ausente. |
| 38 · Exclusão por período | A assinatura, definição e permissões da função coincidem. |
| 90 · MFA nas RPCs | As definições hospedadas de transferência e ação do assistente ainda não contêm a verificação interna desta migration. |
| AAL2 obrigatório · PR #700 | A versão hospedada ainda usa a política condicional por fator cadastrado. |

O levantamento esclarece os efeitos dos 10 nomes sem registro no recorte consultado. O histórico hospedado permanece intacto. Não usar o conjunto de diferenças de nomes ou versões como fila automática de execução ou de reparo do histórico.

**Restauração sintética em PostgreSQL 17.12.** O ensaio partiu da base legada com a migration 38 presente, duas contas fictícias e três transferências. O cluster inteiro foi arquivado desligado. A migration 37 alterou a cópia de origem. O arquivo de 10.169.265 bytes foi extraído em outro diretório e montado com a mesma versão do PostgreSQL. O SHA-256 do arquivo foi `08330774bb5cdf02d41d64971bd5d16e76c86371fc75d686c49660fa4438e8cc`.

A impressão digital de contas, transações, histórico e três definições de funções foi igual antes do upgrade e após a restauração (`21eee6754b14f950d5033d0a7d1249c5`). Uma sessão sintética AAL2 leu os saldos legados esperados e os três lançamentos. Em seguida, o upgrade passou sobre a cópia restaurada e o rollback do ensaio preservou a mesma impressão digital.

#### Preparação para implantação sem custo

O painel do Quantum Finance confirmou que o plano gratuito não inclui backups agendados. O plano de recuperação prevê exportação lógica manual, mantida de forma privada e cifrada. O ensaio físico acima comprova a recuperação da fixture no laboratório.

O ensaio lógico `supabase/tests/backup_transferencia_logico.sh` roda no PostgreSQL descartável do CI antes da migration 37. Ele cria dois bancos separados, arquiva o primeiro com `pg_dump`, restaura o segundo com `pg_restore` e confere os dados, históricos, políticas RLS, privilégios e saldos. Os papéis do stub de Auth já existem no cluster do ensaio. Em um ambiente gerenciado separado, será necessário verificar papéis, Auth, segredos e serviços conforme o destino. Objetos do Storage, se utilizados, exigem proteção separada. Nenhum arquivo com dados hospedados foi exportado.

**Conferência dos saldos.** O ensaio de upgrade calcula o saldo esperado por conta, em centavos, antes do ajuste. A comparação verifica valor e data de abertura, contas ausentes e contas inesperadas. A validação passou em PostgreSQL 17.12 com três contas sintéticas. O controle negativo detectou dois desvios opostos de um centavo, embora o total continuasse igual. A conta sem transferências permaneceu inalterada.

Antes de agendar eventual implantação, preparar e verificar uma cópia do ambiente hospedado, mediante autorização, em destino privado indicado pelo responsável. Na janela, suspender gravações, capturar a referência antes do ajuste, executar a migration 37 uma única vez em uma transação e exigir zero divergências por conta antes do commit. Evitar que IDs ou valores reais sejam copiados para logs ou para o Git. Referências: [PostgreSQL: pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html), [PostgreSQL 17: backup no sistema de arquivos](https://www.postgresql.org/docs/17/backup-file.html) e [Supabase: backups](https://supabase.com/docs/guides/platform/backups).

Mudanças passam por branch isolada e testes sintéticos. Merge exige autorização aplicável. Nenhuma migration em produção, contratação de serviços ou uso de dados financeiros reais.

### C05 · Faturas e pagamentos

A tela de Cartões usa o motor de projeção também para o valor da fatura corrente. O motor exclui compras e pagamentos com `isDeleted` ou `deletedAt` e usa a data de criação como referência para registros antigos sem data de lançamento. Uma compra fictícia de R$ 60,00 e um pagamento de R$ 10,00 geram uma fatura de R$ 50,00 mesmo com compras já excluídas no histórico. A exclusão do pagamento restabelece R$ 60,00 e sua restauração volta a R$ 50,00, tanto com o sinalizador de exclusão do Firebase quanto com a data de exclusão do Supabase. Próximo passo do C05: distinguir fatura vencida com saldo confirmado de fatura sem confirmação, e exigir a competência correta ao registrar um pagamento em atraso. O vencimento sozinho não comprova quitação nem inadimplência.

**Registro de pagamentos por fatura.** Em Cartões, a escolha é explícita mesmo quando há apenas uma opção. A lista mostra faturas abertas e fechadas com saldo nos lançamentos locais, inclusive após a data cadastrada de vencimento. O ciclo aparece pelas datas de fechamento e vencimento (não pelo rótulo interno da competência). O registro conserva a competência escolhida e rejeita opções removidas ou valores atualizados antes de salvar. Sem mudanças em limite, previsão de caixa, banco, nem afirmação de inadimplência; ainda falta comprovar o saldo pelo emissor.

**Limite estimado em Cartões.** O cenário sintético com R$ 200,03 carregados de um ciclo fechado e R$ 35,55 de pagamento vinculado reproduziu o rótulo “Margem Segura” e a exibição de R$ 950,00 livres apesar de R$ 164,48 por conferir nesse ciclo. A tela agora diferencia limite estimado e não confirmado. Quando há saldo local em ciclo fechado com vencimento passado ou sem data de vencimento, soma apenas o saldo local dessas faturas e oculta o limite estimado, sem declarar atraso ou quitação. Quando os lançamentos deixam de indicar esse saldo, mostra a estimativa novamente, não uma confirmação do emissor. A apresentação não altera pagamentos, limite armazenado, projeções ou banco. Os testes do motor cobrem exclusão/restauração do pagamento, e a prévia do PDF mantém sinal e centavos de um estorno fictício; isso não prova o vínculo do estorno ao ciclo do emissor.

**Publicação do limite em Cartões.** [PR #761](https://github.com/welitonsp/quantum-finance/pull/761) no domínio oficial, SHA `38d3f73168f992aecd4e73edee1ce7a34689d948`, Vercel `dpl_Ft8Ns93gVQrhwYki8fBZ4VYNcADG`. Os [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48234224267/job/148068432911) passaram na primeira tentativa, incluindo o aviso da fatura fictícia em 320 e 1440 px.

### C06 · Importação e atribuição de pagamentos

A importação antes atribuía o pagamento à última fatura fechada pela data do débito e pré-selecionava o cartão sugerido pela descrição/valor. A prévia passa a exigir a escolha do cartão e do ciclo, com as datas de fechamento e vencimento; sem escolha, mantém o lançamento sem vínculo com fatura. Preserva vínculos existentes. A simulação de ponta a ponta do formulário usou um extrato fictício com pagamento em dezembro referente a fatura fechada em novembro, sem abater a fatura seguinte.

**Deduplicação por conta.** A conta de destino é escolhida antes da conferência de repetições ou da conciliação. A prévia, a busca no período e a checagem de FITID no Supabase não descartam um lançamento só porque existe outro com os mesmos dados em uma conta diferente. Antes de salvar a conciliação, o cliente confere se o registro ainda está ativo na conta escolhida em seu histórico. Extratos antigos sem conta não são movidos automaticamente; vincular o registro original antes de reimportar quando for a mesma operação. As semelhanças sem identificador não provam que dois extratos representam a mesma operação.

**OFX com múltiplos blocos.** A importação aceita um extrato por arquivo. O parser direto e o worker recusam OFX com mais de um bloco de extrato, origem, lista de transações ou saldo antes de montar a prévia. A extração de saldo também não oferece referência se o arquivo for ambíguo, mesmo que só uma das seções informe saldo. O aviso orienta exportar um arquivo por conta. Não há separação automática nem confirmação do emissor pelo sistema.

**Linhas idênticas sem FITID no mesmo arquivo.** A prévia sinaliza cada ocorrência adicional e deixa sua seleção desligada; a seleção em bloco não inclui essas linhas. Gravação em ambos os backends usa a ordem dentro do grupo para gerar chaves distintas e determinísticas, sem alterar a chave legada da primeira linha nem gravar o índice como campo de transação. A reconciliação não vincula automaticamente as linhas do grupo, e o ajuste de saldo OFX fica suspenso enquanto houver extras para revisar. Não se infere identidade entre arquivos diferentes com movimentos indistinguíveis; a revisão de sobreposição segue o recorte abaixo.

**Extratos sobrepostos sem identidade confirmada.** Quando data, descrição normalizada, valor e direção coincidem com lançamentos de importação no histórico da conta e falta identificador em pelo menos um dos lados, a prévia separa as linhas para revisão. Não as conta como duplicatas confirmadas, não as envia à conciliação nem permite ajuste de saldo OFX com essa pendência. As linhas não ambíguas podem ser importadas; se a pessoa comprovar que a linha separada é uma operação distinta, registra manualmente. A comparação considera CSV, OFX e PDF; dois FITIDs distintos não são classificados como sobreposição e o fluxo manual de conciliação permanece separado. O hash sem FITID evita regravação, mas não identifica qual operação já entrou. O recorte não introduz um identificador por arquivo nem promete correspondência entre descrições distintas.

**Histórico indisponível na importação Supabase.** Erro, timeout ou período acima do limite de conferência não equivalem a histórico vazio. A importação volta à escolha da conta com o arquivo preservado, sem gravar lançamentos nem ajustar saldo. A consulta pagina por ID até uma página vazia, incluindo os excluídos para respeitar as chaves originais. Para excedentes, a tela orienta exportar períodos menores. A leitura paginada não é uma fotografia transacional do banco.

**Ajuste de saldo OFX é opcional e exige cobertura do extrato.** Não é acionado por importação normal sem marcar a opção. A interface não oferece o ajuste quando há linhas descartadas na conciliação, ocorrências iguais em revisão ou correspondência apenas com registros excluídos. Seleção parcial, linhas inválidas e gravação não confirmada também impedem o ajuste. Reimportação sem novidades tem ação separada. A interface avisa que a RPC existente também pode vincular OFX sem conta no mesmo período; restringir essa RPC por identidade do extrato continua pendente.

**Publicação C06.** O [PR #716](https://github.com/welitonsp/quantum-finance/pull/716) está no domínio oficial, SHA `47dca396b66f05f58f1ff10222775c882436bd6e`. Ajuste de saldo requer ação explícita. A restrição do vínculo legado na RPC permanece pendente de uma mudança controlada no banco.

### C04 · Cobertura em Relatórios

Os filtros do Pareto usam todo o histórico carregado, não apenas o mês selecionado na navegação. Durante carregamento, erro ou busca global filtrada, os relatórios não exibem números possivelmente enganosos. Enquanto há páginas por carregar, a interface identifica os gráficos de despesas como parciais, permite carregar mais e oculta recomendações e evolução dos saldos. A evolução é uma estimativa derivada dos saldos cadastrados, não uma medida de patrimônio líquido. Operações datadas após hoje ficam fora dos gráficos de tendências. Nada foi alterado na Home.

**Publicação C04.** O [PR #717](https://github.com/welitonsp/quantum-finance/pull/717) está no domínio oficial, SHA `bbd61c51832c4654688dd0f150eb02f7c95ffac5`. O navegador validou a inclusão de despesas de outro mês no recorte de três meses.

### C10 · Privacidade em Análises

O modo privacidade substitui Análises pela tela de dados ocultos já usada em Movimentações, Contas e Cartões. Os painéis Pareto e Tendências deixam de ser renderizados, em vez de esconder apenas valores. Não altera as demais telas nem conclui a limpeza de sessão no logout.

**Publicação C10 (Análises).** O [PR #718](https://github.com/welitonsp/quantum-finance/pull/718) está no domínio oficial, SHA `c787da2139e18e135c8952d7b7e7f824195d305b`, com 58 casos aprovados no navegador, incluindo Pareto e Tendências no modo privacidade.

### C10 · Isolamento no logout e na troca de conta

A árvore autenticada (incluindo navegação, formulários e dados em memória dos hooks) é remontada quando o UID muda, nos dois provedores. A meta mensal local usa provedor e UID. A chave antiga, sem dono comprovável, fica preservada mas não é exibida nem copiada para nenhuma conta. Preferências do navegador, como tema e privacidade, não são apagadas. O teste de logout usa duas identidades fictícias do emulador; não conclui uma auditoria de todos os caches persistentes.

**Publicação C10 (sessão).** O [PR #719](https://github.com/welitonsp/quantum-finance/pull/719) está no domínio oficial, SHA `c7cd5091e2b6c21248bb1a3388da2becc70c13f8`. Os 59 casos de navegador passaram, incluindo a troca entre contas fictícias com metas separadas.

### C10 · Dados locais do feedback de importação

A confirmação de importação mantém o resumo de registros adicionados, repetidos e inválidos. O aviso experimental com descrições e categorias foi removido: as reações apenas acumulavam cópias locais, sem alimentar categorização ou aprendizado. Ao iniciar, o app limpa somente esse cache obsoleto; a base de lançamentos, regras de categorias, consentimentos e preferências continuam intactos.

**Publicação C10 (importação).** O [PR #720](https://github.com/welitonsp/quantum-finance/pull/720) está no domínio oficial, SHA `0e086935e79c60489b720f506a8767ae50681515`. Os 59 casos de navegador passaram, incluindo importação e remoção do cache obsoleto.

### C12 · Paginação da Linha do Tempo no Supabase

A lista de auditoria consulta a mesma view autorizada, com filtro explícito da conta autenticada, ordenação por timestamp e ID, e cursor após o último item exibido. Busca 50 registros mais um para detectar se há outra página, sem depender da posição dos novos eventos. Ao voltar à aba, revalida a extensão já aberta em lotes limitados; a consulta antiga é cancelada e não altera o estado da nova. Os testes simulam empate de timestamp, consultas concorrentes, erros e troca de usuário. Não é uma fotografia transacional do histórico nem uma alteração no Firebase, em Realtime ou no banco hospedado.

**Publicação C12.** O [PR #721](https://github.com/welitonsp/quantum-finance/pull/721) está no domínio oficial, SHA `eab70d9cad2cb5edc0e653ec3f8c2cf93dfe2fe5`. Testes focados de paginação aprovados; o navegador geral passou com repetição de um caso de formulário não relacionado. A consulta Supabase foi testada com dados simulados, não na base hospedada.

**Paginação concorrente de Movimentações.** Em testes com dados fictícios, a página que já estava em trânsito voltava a inserir um lançamento que uma janela completa mais recente não continha, ou trocava o cursor e desligava o carregamento da nova janela; um erro antigo também aparecia depois que a tela foi desmontada. O cliente passa a invalidar a resposta ao reiniciar a janela, ao receber histórico completo ou ao desmontar. O cursor, as linhas e o indicador de carregamento da requisição válida mantêm-se independentes. Não muda consulta, filtros, paginação por posição, permissões ou banco, nem promete abortar a requisição já enviada.

**Publicação da paginação concorrente.** [PR #762](https://github.com/welitonsp/quantum-finance/pull/762) no domínio oficial, SHA `a23e0325bea2d99da0bc6c7acb711d143a315bf7`, Vercel `dpl_4ZWVU522SPCCzQYLaMJTyXjMwFah`. Os [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48236483956/job/148076484299) passaram na primeira tentativa. Validação focada dos hooks: 53 testes.

**Ampliação durante a recarga.** Em teste com cliente Supabase simulado, uma busca em andamento descartava 500 linhas que acabavam de chegar pelo botão “Carregar mais”. A recarga agora reavalia a extensão da lista a cada bloco; o cenário passa com as 1.000 linhas fictícias na ordem, cursor em 1.000 e sem terceira faixa desnecessária. Respostas parciais que marcam o fim da lista ainda encerram a leitura. Não altera filtros, ordenação, estratégia por posição, permissões ou banco. Não é teste contra o Supabase hospedado.

**Publicação da ampliação durante a recarga.** [PR #763](https://github.com/welitonsp/quantum-finance/pull/763) no domínio oficial, SHA `8e755979cedc1b19a11943727506f21005a4ace9`, Vercel `dpl_BocPpLKuWFN1aLAHdDM5h9SXEpGu`. Os [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48238711673/job/148083761969) passaram na primeira tentativa; a suíte do adaptador Supabase passou com 38 testes.

### C04/C06 · Comparação manual por conta

Em Contas, corrente e poupança podem comparar o saldo digitado do extrato com o saldo calculado na mesma data. O cálculo da diferença é em centavos, é local e não grava ajustes. Falha, saldo ausente ou ambíguo, abertura posterior à referência e resultado desatualizado não são usados como saldo atual. A abertura permanece identificada separadamente; o fluxo de fechamento e o protótipo de caixa agregado não são alterados. A comparação não prova liquidez ou confirmação do banco.

**Referências de produto selecionadas.** Actual Budget e Maybe orientam a conferência por conta; Firefly inspira os testes de transferências sem inflar receita/despesa; Salt, Skyfall e Blueberry orientam estados de valor legíveis e acessíveis; Portfolio Performance e Ghostfolio orientam a futura separação entre aporte, resgate e rendimento. São padrões de produto, não dependências. Redesign da Home, cobrança, processamento de pagamentos, trading e animações decorativas ficam fora desta entrega.

**Publicação C04/C06.** O [PR #722](https://github.com/welitonsp/quantum-finance/pull/722) está no domínio oficial, SHA `4e2ba3685412c4b95a18af41d9ce016544b1ee11`. O Supabase descartável e o navegador demonstraram R$ 1.310 calculados, R$ 1.360 no extrato, diferença de R$ 50 e nenhum ajuste gravado. Os 59 testes gerais de navegador passaram.

### C04 · Cobertura do resumo em Contas

Patrimônio, ativos e passivos só apresentam totais no Supabase quando a contagem exata de contas coincide com IDs únicos e tipos reconhecidos e há saldo calculado na data atual para cada conta. Em carregamento, cobertura parcial ou indisponibilidade, aparecem traços e o estado é explicado sem inventar zeros. Aberturas continuam visíveis por conta, mas não substituem o saldo no resumo. A comparação individual continua disponível quando a conta selecionada tem saldo válido. Este recorte não altera Home, Firebase nem amplia a cobertura das fontes de faturas e dívidas.

**Publicação C04 (resumo de Contas).** O [PR #723](https://github.com/welitonsp/quantum-finance/pull/723) está no domínio oficial, SHA `d79a27ad392e412a45fdb760da84ed40c6c750fe`. Os [58 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48068686340/job/147490593692) passaram. A [homologação isolada](https://github.com/welitonsp/quantum-finance/actions/runs/48068685952/job/147485403843) confirmou que os três totais somem com lista truncada e que a comparação individual continua sem gravar saldo.

**Publicação C06 (revisão de extratos).** O [PR #724](https://github.com/welitonsp/quantum-finance/pull/724) está no domínio oficial, SHA `82816a2ccafd5affb54b11cc2efa85e28686cc2e`. Os [59 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48073232975/job/147505537182) passaram, incluindo reimportação do mesmo CSV e sobreposição entre dois arquivos, sem nova gravação.

### C11 · Cobertura do histórico no chat financeiro

O chat distingue carregamento, erro, filtro e paginação. Nesses estados ele informa por que não pode analisar e não envia a pergunta ao modelo nem usa o saldo parcial para sugerir conclusões. Quando há páginas restantes, o próprio chat permite carregá-las. Comandos de registro explícitos reconhecidos localmente continuam sujeitos à mesma confirmação; uma base incompleta não recebe estimativa de impacto no saldo. Com a consulta pronta, o chat identifica o mês selecionado e, se houver mais de 50 lançamentos no recorte, rotula os detalhes como amostra. A revisão não altera modelos, permissões ou regras do backend e não cobre outros relatórios gerados por IA.

### Movimentações · Busca e seleção no histórico

O campo de busca alimenta diretamente os filtros de descrição e categoria, inclusive ao alternar para Tudo. O termo é comparado por trecho, sem diferença de maiúsculas e minúsculas, ignorando espaços nas pontas. A busca respeita período, tipo e demais filtros. Com termo ativo, marcar todos significa marcar só os resultados; não há opção de ampliar a seleção para registros ocultos. Quando há páginas a carregar, a tela informa que a busca é parcial e oferece Carregar mais mesmo com zero resultados. Não houve mudança no banco nem busca remota em registros ainda não carregados.

**Publicação C11 (chat financeiro).** O [PR #725](https://github.com/welitonsp/quantum-finance/pull/725) está no domínio oficial, SHA `3cb92f5b690659e7f2662a47c6bc1b7f85322400`. Os [60 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48080751555/job/147532536229) passaram, com histórico parcial bloqueando análise até carregar as páginas.

**Publicação de Movimentações.** O [PR #726](https://github.com/welitonsp/quantum-finance/pull/726) está no domínio oficial, SHA `85b4126ad650eaa03862656db26df82fd903b7ef`. Os [61 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48086536986/job/147553157877) passaram, inclusive busca DEMAE em Tudo e seleção sem incluir lançamentos ocultos.

### Movimentações · Foco da busca global durante edição

O formulário de movimentações suspende o foco e o Escape enquanto a busca global está por cima; a busca consome Escape sem propagar ao formulário atrás, inclusive ao fechar com consulta vazia. Fechar a busca não descarta nem salva a edição. Enter em “Nova Transação” abre outro formulário limpo. O teste com temporizador reproduziu o foco roubado antes da correção; o teste de navegador mantém as verificações de foco e campos vazios, além de cobrir a volta à edição por Escape. O PR #749 não foi mesclado após duas execuções em que esse cenário só passou na repetição, embora seus unitários tenham passado.

**Publicação da correção de foco.** [PR #750](https://github.com/welitonsp/quantum-finance/pull/750) confirmado em produção no SHA `8d0443fe631791e99c5dc7b9c74a5b532555ea07`. O [cenário do teclado e os 63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48196274110/job/147941109121) passaram sem repetição no mesmo SHA validado do PR.

### C11 · Projeções e auditoria na Central Quantum AI

A Central não renderiza indicadores, anomalias ou relatório enquanto o histórico estiver carregando, indisponível, filtrado ou paginado. O estado parcial permite carregar mais sem sair da Central. A auditoria recebe só as movimentações do recorte apresentado, não é gerada com recorte vazio ou superior ao limite de 50 linhas do contexto e não reaproveita relatório anterior após perder cobertura ou trocar o mês. A comparação de anomalias não afirma estabilidade sem despesas no mês selecionado e nos três meses anteriores. O recorte não revisa a fórmula de despesas fixas, não muda o motor de projeções, a Home, o provedor nem o banco.

**Publicação da proteção da Central.** [PR #727](https://github.com/welitonsp/quantum-finance/pull/727) em produção no domínio oficial, SHA `feb8dcd062c6d3ea8c5795de0b82eaf12f1880c3`. [62 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48091122455/job/147569411014) aprovados, incluindo o cenário com 501 lançamentos.

### C11 · Comprometimento com despesas fixas

O cartão usa as recorrências de despesa ativas hoje, com o mesmo equivalente mensal (anuais/12, em centavos) da tela Despesas Fixas, comparado à receita registrada no mês selecionado. Gastos avulsos, recorrências pausadas e receitas recorrentes não entram no numerador. O indicador não reconstrói obrigações de meses passados nem confirma pagamentos. Sem recorrências de despesa ativas ou receita positiva, ou em carregamento/falha de leitura, não exibe percentual de risco. Quando o gasto supera a receita, o percentual real fica visível; só a barra para em 100%. Sem mudanças de schema, permissões ou dados de produção.

**Publicação do cálculo de despesas fixas.** [PR #728](https://github.com/welitonsp/quantum-finance/pull/728) em produção no domínio oficial, SHA `6462ed26bc4e478bc3738fff950d91bbdd8e0023`. [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48095667323/job/147587123789) aprovados, incluindo R$ 400 de recorrência equivalente sobre R$ 1.000 de receita.

### C11 · Cobertura e consentimento no briefing de IA

O Briefing IA existente só é montado com histórico carregado, sem filtros, sem falha de leitura e sem páginas restantes, com consentimento confirmado e modo privacidade desligado. Em histórico parcial, filtrado ou indisponível, mostra o motivo sem disparar a IA. Perder a elegibilidade descarta o briefing anterior. Sem receita ou despesa não se força a geração; respostas antigas não substituem as de uma nova solicitação. Este recorte não redesenha a Home, não altera o modelo nem recalcula outros widgets ou a projeção subjacente.

**Publicação da proteção do Briefing IA.** [PR #729](https://github.com/welitonsp/quantum-finance/pull/729) em produção no domínio oficial, SHA `e721443a0ccc6ae6a9b49d319153cbec30ddae99`. [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48100007894/job/147600600393) aprovados, incluindo 501 lançamentos, chamada só após a paginação e ocultação em modo privacidade.

### C04/C11 · Classificação nas análises por período

Totais de receita/despesa, evolução diária e categorias nas análises da tela Hoje e no contexto histórico do Briefing IA usam a mesma base. Transferências internas, pagamentos de fatura identificados e movimentos de principal de investimentos ficam fora do resultado do orçamento; rendimentos permanecem como receita. O movimento líquido acumulado continua contando aporte/resgate como movimento, exclui transferências internas e fatura identificada, e não se apresenta como saldo bancário. O briefing não informa taxa de retenção sem receita. Sem alteração no saldo das contas, motor de previsão, demais painéis, banco ou lançamentos registrados.

**Publicação dos totais por período.** [PR #730](https://github.com/welitonsp/quantum-finance/pull/730) em produção no domínio oficial, SHA `27c52d8e548524e401348703e9f2370dd079c0cc`. [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48104115585/job/147617303461) aprovados, incluindo a soma dos gráficos nos temas claro e escuro.

### C04 · Cartões de resultado mensal

Os cartões em Análises & Projeções usam a mesma classificação orçamentária dos gráficos: excluem transferência interna, fatura paga identificada e aporte/resgate de principal. O resultado registrado é receita menos despesa, não saldo atual. Ritmo diário e resultado projetado só aparecem no mês corrente quando há base; a projeção continua sendo estimativa, não caixa bancário. Sem histórico completo os cartões explicam a lacuna em vez de apresentar um total local parcial. Sem mudança no saldo das contas, banco, demais previsões ou redesenho da Home.

**Publicação dos cartões mensais.** [PR #731](https://github.com/welitonsp/quantum-finance/pull/731) em produção no domínio oficial, SHA `f21f9e65a7e4808c90b575d39840037b6cdf9849`. [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48108496039/job/147631594354) aprovados: R$ 949,65 de resultado nos temas claro e escuro, sem projeção no mês anterior e sem cartões com histórico parcial.

### C04 · Cobertura em indicadores e gráficos por período

Na seção Análises & Projeções da tela Hoje, os cartões mensais, totais por período e gráficos só aparecem quando termina a leitura do histórico sem filtros, erros ou páginas restantes. Um aviso comum informa o motivo e permite carregar a próxima página no próprio painel, sem mudar o período escolhido. A regra é conservadora mesmo em recortes curtos, pois o acumulado depende do histórico inteiro. Não muda o consolidado do servidor, os outros widgets (incluindo mapa de calor, orçamentos e previsão de caixa), o saldo bancário ou o banco.

**Publicação da proteção dos indicadores e gráficos.** [PR #732](https://github.com/welitonsp/quantum-finance/pull/732) em produção no domínio oficial, SHA `bbcd72527d0ba2c0a0eda5e3be51840715c9d890`. [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48113605095/job/147650950197) aprovados; gráfico oculto com 500 de 501 lançamentos e total de R$ 501,00 após a paginação.

### C04 · Cobertura no cartão de projeção de caixa

O cartão Projeção de Fluxo de Caixa em Análises & Projeções não roda nem mostra saldo futuro, selo de saúde ou risco enquanto o histórico local estiver parcial, filtrado, carregando, indisponível ou vazio. Na lacuna parcial a paginação fica disponível no mesmo painel. O texto identifica uma estimativa por histórico e saldo de referência, sem afirmar que inclui despesas fixas datadas. Este recorte não recalcula o motor nem valida a reconciliação do saldo inicial ou a cobertura de outras previsões.

**Publicação da proteção da projeção de caixa.** [PR #733](https://github.com/welitonsp/quantum-finance/pull/733) no domínio oficial, SHA `b20926ac090cc9db659750b712e921ae651e7e1b`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48119507112/job/147671798137) passaram; o saldo em 30 dias só apareceu após carregar o 501º lançamento.

### C04 · Atualização da previsão após editar lançamentos

Corrigir o tipo do lançamento ou vinculá-lo a uma fatura recalcula a previsão mesmo com o mesmo ID, valor e data. A simulação probabilística aguarda os novos parâmetros, cancela o cálculo anterior e ignora mensagens atrasadas; re-renderizações com os mesmos parâmetros não iniciam outro cálculo. As fórmulas, o saldo de origem e o banco não mudam. O item C04 continua aberto para comprovar a cobertura do saldo de referência e das outras previsões.

**Publicação do recálculo da previsão.** [PR #734](https://github.com/welitonsp/quantum-finance/pull/734) no domínio oficial, SHA `e82a0c357ca7fb0d199a979dd5016c6440fbe667`. As três regressões e os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48124204763/job/147688781359) passaram.

### C04 · Saldo de referência para a projeção

No Supabase, a tela Hoje só usa o saldo para previsão (cartão e risco no Briefing IA) quando a consulta do dia da sessão atual cobre a lista exata de contas e devolve um saldo em centavos por conta, mais o saldo explícito dos lançamentos sem conta. Zero explícito é válido; erro, ausência, duplicação ou truncamento suspendem a previsão, sem impedir a leitura do briefing histórico, com indicação neutra no lugar do selo “Finanças Estáveis”. O filtro por conta não é tratado como caixa consolidado. Sem alterar a RPC, as permissões, as fórmulas ou os outros indicadores que ainda usam a abertura como fallback. Não comprova conciliação com banco nem cobre as outras superfícies de projeção.

**Publicação da proteção do saldo de referência.** [PR #735](https://github.com/welitonsp/quantum-finance/pull/735) no domínio oficial, SHA `bcc8c3866c53941a3e86fc63181a2fcaa340303a`. Os [63 testes gerais de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48129328272/job/147706939559), a [validação da recuperação após falha de saldo](https://github.com/welitonsp/quantum-finance/actions/runs/48129328225/job/147700930641) e a [conferência de Contas](https://github.com/welitonsp/quantum-finance/actions/runs/48129328357/job/147700930985) no Supabase local passaram.

### C04 · Cobertura dos alertas de orçamento em Hoje

Alertas de orçamento e Orçamentos Quânticos aguardam histórico completo, sem exibir percentuais, sugestões do widget ou o “Tudo sob controle” com histórico incompleto. Lembretes de faturas e recorrências continuam baseados nas respectivas fontes. O painel distingue carregamento, recorte filtrado, páginas faltantes e falha; a paginação existente restaura a avaliação. Não muda fórmulas, dados, permissões, planejamento fora de Hoje ou outras análises do briefing diário.

**Publicação da proteção dos alertas de orçamento.** [PR #736](https://github.com/welitonsp/quantum-finance/pull/736) no domínio oficial, SHA `29151aaf0d89916097486642c75249a4268cf163`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48133822982/job/147720769000) passaram. O alerta de R$ 501,00 contra o limite de R$ 500,50 só apareceu depois de carregar o 501º lançamento.

### C04 · Cobertura do Briefing de Hoje

O resumo diário local aguarda histórico completo antes de apresentar anomalias, taxa de poupança, estimativa ou sugestão de criar orçamento. Qualquer confirmação de orçamento em aberto é descartada se a cobertura deixa de ser completa. A estimativa é identificada como resultado do mês (receitas estimadas menos despesas), não saldo da conta; sem movimento do mês não vira uma projeção de R$ 0. O resultado recalcula quando mudam as receitas recorrentes pendentes. Não modifica o Briefing IA, as fórmulas ou o banco.

**Publicação do Briefing de Hoje.** [PR #737](https://github.com/welitonsp/quantum-finance/pull/737) em produção, SHA `d96c521d12c8ec6275e5bac8965f928f9874cc84`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48139096652/job/147740515081) passaram, com a estimativa de volta após a paginação.

### C04 · Fontes do cartão “Posso gastar hoje?”

O cartão e o modo crise aguardam histórico completo e as leituras de saldo, cartões e recorrências. Na tela Hoje com Supabase, não usam abertura ou consulta de cartões com erro ou truncada; zero cartões confirmado não equivale a uma falha. O cartão rotula o valor como estimativa com base no saldo e nos compromissos registrados, não garantia de disponibilidade bancária. A fórmula permanece a mesma e o recorte não confirma obrigações não registradas, faturas com o emissor ou completude de outras superfícies.

**Publicação da proteção da estimativa para gastar.** [PR #738](https://github.com/welitonsp/quantum-finance/pull/738) em produção, SHA `872bc2e68b741589d80da3001687691bd1833426`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48145726399/job/147765093648) e a [recuperação de saldo e cartões no Supabase local](https://github.com/welitonsp/quantum-finance/actions/runs/48145726301/job/147759055598) passaram.

### C04 · Cobertura do resumo principal de Hoje

O resumo não exibe abertura (ou saldo calculado sobre histórico legado incompleto) como saldo atual. Um saldo consolidado já confirmado pelo Supabase continua disponível mesmo com paginação local. Diagnóstico, retenção, tendência de seis meses e total de investimentos do mês não tratam fontes incompletas como completas. A ação de nova movimentação e os valores mensais com suas regras próprias de cobertura continuam disponíveis. Sem alterar fórmulas, estrutura principal, permissões ou banco; outras seções da tela Hoje permanecem fora deste recorte.

**Publicação do resumo principal com saldo verificado.** [PR #739](https://github.com/welitonsp/quantum-finance/pull/739) em produção, SHA `50e189c1af95789f5bb475adb8f12d2c479030e0`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48150409153/job/147779729380) passaram; o [Supabase local](https://github.com/welitonsp/quantum-finance/actions/runs/48150409096/job/147775698341) mostrou R$ 410,00 confirmados após a falha, não R$ 500,00 de abertura.

### C04 · Cobertura dos indicadores de Saúde Financeira

Os painéis de taxa de poupança, endividamento, patrimônio, score e recomendações derivadas aguardam histórico, saldo, totais e leituras de compromissos/dívidas adequados. Fluxo semanal, desafio e Briefing IA têm regras próprias e não mudam. O histórico mensal de score não grava quando falta cobertura, nem grava métricas do mês selecionado no registro do mês atual quando eles diferem. Registros anteriores não são apagados ou recalculados. Sem mudanças nas fórmulas, no armazenamento ou na estrutura da tela.

**Publicação do diagnóstico com cobertura.** [PR #740](https://github.com/welitonsp/quantum-finance/pull/740) em produção, SHA `f47ea94b6687b424e6b0a23f962d825b7ffbfc06`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48153671549/job/147791805151) passaram, incluindo ausência da ficha de score com histórico parcial e gravação no mês correto após recuperação.

### C04 · Fontes do Fluxo de Caixa Semanal

O gráfico observado depende do histórico sem recortes; a estimativa de duas semanas também precisa das recorrências. A lista de vencimentos cadastrados permanece disponível com recorrências confirmadas, mesmo se o extrato estiver incompleto. Uma falha nas recorrências preserva o gráfico observado, mas não apresenta estimativa ou vencimentos. Sem alterar fórmulas ou banco. A cobertura de fontes não certifica a estimativa.

**Publicação da cobertura do fluxo semanal.** [PR #741](https://github.com/welitonsp/quantum-finance/pull/741) em produção, SHA `0dbba6c0f5f263c988c3947f99a2cfa28b5fa20c`, [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48157677918/job/147806127088) aprovados.

### C04 · Comparação e sinal no fluxo semanal

A variação de gastos compara as duas últimas semanas encerradas e mostra as datas comparadas, sem confundir a semana atual parcial com a anterior. O resultado estimado e a variação apresentam o sinal e os centavos; a fórmula de previsão não muda. **Pendente:** separar a participação de recorrências na média histórica. Supabase e Firebase marcam o lançamento como recorrente, mas os fluxos agendados não identificam nele a regra individual que o gerou; no fluxo de um toque, o marcador também pode ser aplicado a um lançamento prévio. Não fazer pareamento por descrição nem descartar todos os marcados. Mantida a estimativa; falta vínculo rastreável para recalibrar com segurança.

**Publicação da comparação entre semanas.** [PR #742](https://github.com/welitonsp/quantum-finance/pull/742) em produção, SHA `a242ead35842c86bc6016d8126fbc2412cee25d5`. [Seis regressões específicas](https://github.com/welitonsp/quantum-finance/actions/runs/48161452962/job/147814757312) e [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48161452962/job/147820185932) aprovados.

### C04 · Vencimentos cadastrados no fluxo semanal

O card filtra despesas recorrentes antes de limitar a cinco itens, soma apenas os itens exibidos, indica quantos ficaram fora e preserva centavos. A agenda representa vencimentos cadastrados na janela atual (mês atual e próximo), não o valor em aberto informado pelo banco nem o saldo projetado. O cálculo da estimativa e a janela permanecem iguais.

**Publicação da agenda de vencimentos.** [PR #743](https://github.com/welitonsp/quantum-finance/pull/743) em produção, SHA `48b93c97dd43a53e5a49da3abb7774cc39859058`. [Regressões da agenda](https://github.com/welitonsp/quantum-finance/actions/runs/48165213481/job/147828124842) e [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48165213481/job/147832797816) aprovados.

### C04 · Cobertura do Desafio de Economia

Histórico incompleto ou filtrado não inicia novos desafios nem monta a lógica que calcula progresso, concede XP ou encerra desafios. Após restaurar a cobertura, o módulo reavalia com os lançamentos disponíveis. Sem apagar desafios, reverter pontuações antigas nem mudar fórmulas de metas e XP.

**Publicação da cobertura do desafio.** [PR #744](https://github.com/welitonsp/quantum-finance/pull/744) em produção, SHA `2111ea13b907b7de8db1d1674ae3615a16842090`. [Regressão de XP](https://github.com/welitonsp/quantum-finance/actions/runs/48169700785/job/147844022379) e [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48169700785/job/147847875061) aprovados.

### C04 · Resultado final do Desafio de Economia

O cartão mantém marcos intermediários, mas só grava vitória após o prazo. No encerramento, grava status e XP juntos e não reduz XP confirmado. Desafios já encerrados não recebem nova atualização automática. Sem alteração de datas, esquema ou permissões. **Pendente:** excluir liquidação de fatura e outros movimentos que não sejam consumo; preservar a mesma regra na base e no progresso. Não reinterpretar desafios com base histórica persistida sem uma forma segura de distinguir as regras aplicadas.

**Publicação do resultado do desafio.** [PR #745](https://github.com/welitonsp/quantum-finance/pull/745) em produção, SHA `e1ec7689778606a8bfc49934c77d4fdbe18c9897`. [Cinco regressões do widget](https://github.com/welitonsp/quantum-finance/actions/runs/48173302638/job/147856645702) e [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48173302638/job/147861837117) passaram.

### C04 · Cobertura dos alertas locais do Quantum Copilot

O Copilot não faz avaliações de gastos com histórico incompleto ou recortado, nem trata saldo não confirmado ou saldo de abertura como caixa. O ritmo observado é uma estimativa condicional sem novas entradas, não um cálculo de reserva de emergência. As assinaturas têm cobertura independente: não são avaliadas com recorrências indisponíveis; podem aparecer mesmo sem extrato completo. Sem envio a IA, rede, banco ou gravações.

**Publicação das fontes de alertas.** [PR #746](https://github.com/welitonsp/quantum-finance/pull/746) em produção, SHA `8e404de42bae5a6cf986e01bf2a4b69475df839e`. Os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48177567349/job/147883221357) passaram sem repetição, incluindo o aviso com 500 de 501 lançamentos e a retirada do aviso após completar o histórico.

### C04 · Comparação semanal no Quantum Copilot

O Copilot compara as duas últimas semanas encerradas (segunda a domingo, no fuso do aparelho) e exibe os dois recortes de datas. A semana em andamento, inclusive o domingo ainda em curso, não entra na comparação. Aplica a mesma classificação e os mesmos limiares de alerta, com valores em centavos. Não compara sem gastos registrados na semana de referência.

**Publicação da comparação semanal.** [PR #747](https://github.com/welitonsp/quantum-finance/pull/747) em produção, SHA `6b4dccd6524a9f7f9232e0e69b9a2caf54ba7a42`. Passaram as [quatro verificações do hook](https://github.com/welitonsp/quantum-finance/actions/runs/48182314143/job/147888250601) e os [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48182314143/job/147893153695).

### C04 · Periodicidade das assinaturas no Copilot

O alerta soma somente assinaturas de despesa ativas e apresenta R$/mês e R$/ano separadamente, sem converter o preço anual em cobrança mensal. Mantém o comportamento legado de mensal quando falta frequência e de saída quando falta tipo. Dá preferência ao valor em centavos e usa o campo legado em reais apenas na ausência de centavos. Mostra valores cadastrados, não vencimentos nem débitos confirmados. Sem alterar cadastros ou armazenamento.

**Publicação da periodicidade das assinaturas.** [PR #748](https://github.com/welitonsp/quantum-finance/pull/748) em produção, SHA `a546be4d0e39226a42816d7a9eab3705583b5373`. Passaram [52 testes direcionados no CI](https://github.com/welitonsp/quantum-finance/actions/runs/48185978616/job/147901010702) e [63 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48185978616/job/147905697191).

### C04 · Período observado no Quantum Copilot

Na base mensal do Copilot, entradas e saídas só entram do primeiro dia do mês até a data civil de hoje, no fuso do aparelho. Lançamentos futuros do mesmo mês não alteram o ritmo de caixa, o pico por categoria ou a taxa de poupança. O corte não altera lançamentos, outras métricas ou vencimentos. Em teste sintético, adicionar gastos e receitas de amanhã não mudou a estimativa de 20 dias, o alerta por categoria nem os 50% observados.

**Publicação do corte de data.** [PR #749](https://github.com/welitonsp/quantum-finance/pull/749) publicado no SHA `abc4ce54215041c34161e79f1cc797574959d524`. O [CI após a correção da busca](https://github.com/welitonsp/quantum-finance/actions/runs/48198810637/job/147948780133) passou com 63 testes de navegador, incluindo Enter e Escape.

### C04 · Consumo e sobra do mês no Quantum Copilot

O pico por categoria, a comparação de semanas e a sobra do mês seguem a classificação do orçamento. Compras contam como gasto; fatura paga não repete a compra. Aportes, resgates e transferências não viram gastos ou receita, preservando rendimento reconhecido como receita. O pico exige ao menos cinco despesas históricas, não cinco lançamentos de qualquer natureza. A sobra compara receitas e gastos registrados no período; não afirma que a diferença foi aplicada nem muda o cálculo do caixa. A classificação reutiliza os sinais existentes, sem heurísticas novas de conciliação.

**Publicação da classificação do orçamento do Copilot.** [PR #751](https://github.com/welitonsp/quantum-finance/pull/751) confirmado em produção, SHA `080ae4b2aed4f63111b7d8e35668466974d9557d`. A [suíte do navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48202172287/job/147960351609) passou 63 testes, incluindo o da busca sem repetição.

### M-01 · Ciclo de leitura de arquivos

Ao encerrar a leitura ou sair do componente, as solicitações pendentes são canceladas tanto antes como depois de enviar o arquivo ao leitor. Uma leitura atrasada não é enviada ao leitor encerrado. Testes isolados cobrem respostas fora da ordem, saldo do OFX, pedido de senha PDF, opções de mapeamento CSV e cancelamento. Não usa arquivos reais, não lê credenciais e não altera lançamentos ou o parser.

**Publicação do cancelamento de leituras.** [PR #752](https://github.com/welitonsp/quantum-finance/pull/752) publicado no SHA `1a39c5559cd5cd4dfc534aab3454d91c3b173da8`. Cinco testes focados passaram e a [suíte do navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48205454170/job/147970715913) passou 63 testes sem repetir tentativas.

### M-01 · Prévia de PDF fictício

O teste `e2e/tests/04-import-pdf.spec.ts` usa o importador e o leitor PDF.js reais com uma fatura sintética de texto em duas colunas. A prévia deve mostrar compra de R$ 1.234,56 em dezembro e estorno de R$ 7,04 em janeiro, sem aceitar 31/02. A consulta ao emulador precisa responder com sucesso e não retornar lançamentos antes da confirmação final nem após fechar a prévia. O cenário não altera as regras monetárias nem comprova suporte a PDF escaneado, protegido ou de outro emissor.

**Publicação da cobertura de PDF.** [PR #753](https://github.com/welitonsp/quantum-finance/pull/753) verificado no domínio oficial, SHA `9946d9b4e0aa6d3f44cc365908fe28ee46e5a404`. [64 testes de navegador passaram](https://github.com/welitonsp/quantum-finance/actions/runs/48208000163/job/147979801682) sem nova tentativa, incluindo a prévia de PDF e a confirmação de que fechar não grava.

### M-01 · Período dos alertas locais do Copilot

O [relatório V8](https://github.com/welitonsp/quantum-finance/actions/runs/48208000163/job/147976710176) do #753 mostrou 94,35% de ramos no motor puro `src/lib/insightsEngine.ts` e 70,83% no hook `src/hooks/useInsightsEngine.ts`. A leitura dos dois detectou um risco concreto no hook da tela Copilot: a tendência usava o mês até hoje, mas a despesa por categoria e as anomalias incluíam lançamentos futuros do mês inteiro. No teste de 3 de dezembro, um gasto fictício de R$ 9.900,00 agendado para dia 20 aparecia como anomalia e elevava R$ 303,03 para R$ 10.203,03, embora a tendência não o usasse. A correção reutiliza o mesmo recorte para todos os alertas; a consulta ao mês já encerrado continua completa. Não altera o motor puro, o Dashboard, o planejador nem o dado gravado. A distinção de consumo em relação a aportes e resgates nos alertas locais deve ser testada separadamente.

**Publicação do recorte local.** [PR #754](https://github.com/welitonsp/quantum-finance/pull/754) verificado no domínio oficial, SHA `fb7818d8c49a41dcbf15e37032b0ec7b3fa1d5b7`, com [64 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48210562753/job/147988512558) aprovados sem retentativa.

### M-01 · Classificação dos alertas locais do Copilot

A tela Copilot usa a mesma classificação de orçamento dos alertas da Home: aportes, resgates, transferências e pagamento de fatura não alteram gastos, tendências ou anomalias. Salário e rendimentos reconhecidos seguem como receita. Uma compra fictícia de R$ 100,01 continua em R$ 100,01 na categoria mesmo com aporte de R$ 9.900,00; um rendimento de R$ 123,45 entra na comparação como receita. Os testes distinguem um aporte fora do padrão de uma compra fora do padrão. A mudança não altera saldos, lançamentos, conciliação, planejamento ou o motor puro. Este recorte encerra M-01 por risco, sem prometer cobertura de todos os formatos PDF ou ramos. Após a homologação, confira C08 (obrigações de grupos) antes de abrir mudança, sem acesso a dados reais ou aplicação de migrations.

**Publicação da classificação local.** [PR #755](https://github.com/welitonsp/quantum-finance/pull/755) confirmado no domínio oficial no SHA `5b24a4cdd51e33fb5851089c65e10ef5c2a59ee9`. Os 23 testes do hook e [64 de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48213028793/job/147997581077) passaram. M-01 encerrado no recorte de risco testado.

### C08 · Obrigações compartilhadas na exclusão da conta

**Achado reproduzido com dados fictícios.** O serviço Supabase chama `delete_my_account`, e a função versionada apaga a linha de `auth.users`. As [tabelas de grupos](../../supabase/migrations/20261120000022_grupos.sql) vinculam titular, pagador e cota à conta com exclusão em cascata. O [teste de exclusão](../../supabase/tests/rls_excluir_conta.sql) cobre a conta pessoal; o [teste de grupos](../../supabase/tests/rls_grupos.sql) verifica acesso e operações do grupo, mas não cruza os dois fluxos.

O ensaio em PostgreSQL em memória (PGlite 0.6.3) usou somente as definições versionadas das tabelas de grupos e uma tabela de identidades fictícia. Em três transações revertidas, o estado inicial era um grupo de duas pessoas e uma despesa de R$ 100,01 dividida em R$ 50,01 e R$ 50,00:

| Conta removida | Resultado do esquema versionado |
|---|---|
| Titular, com a outra pessoa como pagadora | Grupo, despesa e duas cotas sumiram. |
| Pagador que não é titular | Grupo permaneceu; despesa e duas cotas sumiram. |
| Participante que não é titular nem pagador | Despesa de R$ 100,01 permaneceu, mas apenas R$ 50,01 em cotas. |

O ensaio prova a cascata estrutural, não a configuração do banco hospedado, a RPC autenticada ou suas políticas. Nenhum dado real, serviço hospedado ou migration foi usado.

**Critérios para desbloquear.** Não teste com contas reais. Antes de alterar o banco, definir transição de titularidade e tratamento de vínculos financeiros com dados pessoais removidos, distinguindo sair do grupo de excluir a conta. A primeira proteção no servidor deve impedir perda de histórico quando não houver um caminho seguro; aviso de interface por si só não resolve. Homologar em ambiente descartável: duas identidades do grupo e uma externa, despesas e cotas pagas/abertas, preservação de totais e histórico após exclusão, leitura pelos membros restantes e nenhuma ampliação de acesso. Manter C08 bloqueado sem preparar/aplicar migration neste recorte. Em paralelo, seguir C11 para testar o escopo do contexto do Copilot e consentimento com dados sintéticos.

**Registro no checklist oficial.** [PR #756](https://github.com/welitonsp/quantum-finance/pull/756) integrado no SHA `9ad95f310a49241a8224708affaa281c50da4154`, verificado no domínio oficial, com [64 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48215271443/job/148003668906) aprovados. Somente documentação; C08 continua bloqueado.

### C11 · Dados enviados no chat e na auditoria

O teste com transporte substituído por um stub mostrou que o cliente enviava identificadores internos de lançamentos no chat e na auditoria, embora os dois servidores não precisem deles para montar esses relatórios. A lista de recorrências do cliente também podia exceder as 50 linhas que os servidores já aceitavam. Chat e auditoria agora compartilham uma projeção sem IDs de linhas, usuário ou conta; continuam enviando os valores em centavos, período e descrições mascaradas, e limitam lançamentos e recorrências a 50 antes do envio. Categorização em lote mantém o ID necessário para associar cada resposta à linha. Não houve envio de dados de teste a provedores, alteração de consentimento, cotas, banco ou Edge Function. A revisão confirmou a presença da barreira de consentimento/cota no código; esta prova não equivale a teste de autorização no ambiente hospedado. Próximo recorte: resposta atrasada após mudança de sessão ou contexto.

**Registro de publicação.** [PR #757](https://github.com/welitonsp/quantum-finance/pull/757) integrado em `fee451a9899cf51c4b8fbcfc92d87d45833c9346`, confirmado no domínio oficial (Vercel `dpl_5x7FNXntfTB7JJukwwAMCou5o67h`), com [64 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48217185785/job/148010956950) aprovados na primeira tentativa.

### C11/C10 · Respostas atrasadas do chat

Com serviços simulados, quatro cenários falharam antes da correção: o chat continuava bloqueado ao trocar de mês; respostas após a purga voltavam a popular a conversa na aba (reproduzido com e sem desmontagem por troca de sessão); e um classificador atrasado disparava a consulta do recorte anterior. O chat agora invalida respostas pendentes ao mudar mês, conta, cobertura ou visibilidade e consulta a versão da purga para não restaurar a memória ou exibir a resposta de uma sessão encerrada. Uma nova pergunta no mês atual não espera a anterior. A auditoria já separava a montagem por mês; um teste de respostas fora de ordem confirmou que o relatório novo permanece. Foram 54 testes locais com dados fictícios e transporte simulado. Não significa cancelamento da requisição já enviada, prova de autorização no servidor ou validação de privacidade do chat flutuante, que é o próximo recorte.

**Registro de publicação.** [PR #758](https://github.com/welitonsp/quantum-finance/pull/758) integrado em `dface07de9043d4c77a0c1acc2702c42fc27b956`, confirmado no domínio oficial (Vercel `dpl_8Q4maAgRfpTgeQrBvVjDyKZRPSmf`), com [64 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48219862811/job/148020537196) aprovados na primeira tentativa.

### C10 · Chat no modo privacidade

O teste do Copilot confirmou que o acesso ao chat permanecia à vista em modo privacidade. A condição do chat flutuante também não verificava o modo. Agora o modo privacidade remove o chat e seus dois acessos, transfere o foco para o controle de privacidade se o chat estava aberto e não reabre a conversa ao desativar. A desmontagem aciona a proteção de respostas atrasadas do #758. O teste de navegador usa resposta fixa e atraso controlado, confere o conteúdo anterior, a resposta atrasada, o foco e a retomada normal; não chama IA externa nem altera consentimento. A memória anterior da aba não é apagada só por ocultar a interface. O teste do Copilot falhou antes; 41 testes locais passaram após a correção. Próximo recorte executável: C07, repetição de transferências com dados sintéticos.

**Registro de publicação.** [PR #759](https://github.com/welitonsp/quantum-finance/pull/759) integrado em `1f3ed47853786371fa78925b65b23b1341c699a6`, confirmado no domínio oficial (Vercel `dpl_28t4H2fr8o5J1pD1ngPgB2TeRpHj`). [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48229862797/job/148054082512) passaram na primeira tentativa do SHA final.

### C11 · Consulta de renda sem proposta de registro

A homologação do chat mostrou que “Quanto recebi este mês?” era confundida com um lançamento pelo roteador opcional; “Quanto eu ganhei em novembro de 2026?” e “Quanto foi que recebi por transferência?” têm o mesmo tipo de intenção de leitura. Ao reconhecer a pergunta, o chat não pede um valor para registrar, não abre proposta e não chama o classificador de ações; usa a consulta normal somente com histórico completo. Comandos como “recebi 500 de pix” continuam propondo registro apenas com confirmação. O cenário de navegador de privacidade agora usa a consulta de renda ao reabrir e conserva a checagem de nenhuma gravação. Testes usam transporte simulado; nenhum provedor, banco hospedado ou dado real foi usado.

**Registro de publicação.** [PR #760](https://github.com/welitonsp/quantum-finance/pull/760) integrado em `3954d5a7054d4ad322000074c151c574e88b488b`, confirmado no domínio oficial (Vercel `dpl_HK5pEWjFPBTDUu3DtgHfDkBhHrMz`). [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48231794323/job/148059570317) passaram na primeira tentativa.

### Ação de 1 Toque · Lista de recorrências e prévia

A revisão local verificou que o cartão de recorrências e a proposta de orçamento no Briefing já existem. Neste recorte, o modo privacidade retira a lista de 1 Toque e a prévia da tela; desligar a privacidade não reabre a prévia. Uma ação já confirmada pode terminar no mesmo lançamento: o botão fica indisponível enquanto registro e vínculo estão em curso. Os testes usam o cartão e a confirmação reais no DOM, com gravação e vínculo simulados; não alteram o banco. Falta validar, em um recorte separado, a recuperação quando o lançamento é criado mas a marcação da recorrência falha. Não presumir que é seguro confirmar de novo. A mudança cobre o cartão de recorrências, não todo o Briefing nem as outras áreas da Home.

**Publicação da privacidade em recorrências.** [PR #764](https://github.com/welitonsp/quantum-finance/pull/764) no domínio oficial, SHA `6000ec12535e90042dee165f4c1f57ae5248b7cf`, Vercel `dpl_DdKQK6Ld3rw4hDqygGNF2HReA4xo`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48244462320/job/148102304098) passaram na primeira tentativa após a correção da montagem de teste do painel.

**Registro criado, vínculo não confirmado.** Um teste simula criação com ID e falha no retorno do vínculo. O cartão fecha a confirmação, informa que o lançamento existe e manda conferir Movimentações, sem exibir sucesso completo, refazer gravação ou oferecer novo registro para a mesma recorrência e mês no cartão aberto. O aviso acompanha o modo privacidade. A proteção não persiste após remontar/recarregar, nem cobre resposta perdida da própria criação. Uma garantia entre sessões exige contrato idempotente ou conciliação com o servidor, fora deste recorte.

**Publicação do aviso de vínculo.** [PR #765](https://github.com/welitonsp/quantum-finance/pull/765) no domínio oficial, SHA `3c56b6187308e262737f3f3032a4c7c3bcb743f2`, Vercel `dpl_CPxyiXUHTPZX2xPbyP2GZkyo4iZH`. Os [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48247868267/job/148114798837) passaram na primeira tentativa.

**Repetição na mesma prévia.** Com transporte simulado, a primeira confirmação cria o lançamento mas não devolve resposta; antes, uma nova confirmação saía sem a chave da primeira e o simulador criava outro. A Ação de 1 Toque preserva em memória a chave UUID da operação, a proposta original e o usuário da confirmação. Só reenvia se o usuário confirmar novamente na mesma prévia em menos de 15 minutos; vencido o prazo, orienta conferir Movimentações e não envia outra chave. O vínculo então usa o ID devolvido pelo servidor. Comportamento dos demais consumidores não muda. Não há armazenamento local de valores ou chaves, nem teste ou mudança no banco hospedado. Fechar a prévia, abrir privacidade, recarregar ou trocar de dispositivo encerra esse mecanismo. A garantia entre sessões segue bloqueada até existir confirmação no servidor por recorrência e competência; não reconciliar lançamentos só por valor e data.

**Publicação do reenvio na mesma prévia.** [PR #766](https://github.com/welitonsp/quantum-finance/pull/766) no domínio oficial, SHA `260e5c89aaaebf6f0a07171c912b1592f63aa9e6`, Vercel `dpl_FkYBYamfyXSKwsEpZkL97AVUhrxt`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48285610465/job/148242877311) passaram na primeira tentativa, além de 62 testes focados. Não cobre recarregar a página.

### Gêmeo Financeiro · Cobertura do histórico

O simulador existente renderizava DNA e Cone de Incerteza com uma amostra de lançamentos, mesmo quando o aplicativo ainda tinha páginas a carregar. O Gêmeo passa a receber o estado de cobertura do aplicativo e não inicia a simulação enquanto os dados estão parciais, filtrados, indisponíveis ou carregando. A perda de cobertura encerra o worker e retira o resultado; a recuperação calcula de novo. Histórico vazio confirmado mantém o fluxo de compromissos reais. Os testes usam transações e worker simulados. Não muda fórmulas nem a Central de Simulação; a confirmação do saldo de partida e dos compromissos não foi avaliada neste recorte.

**Publicação da cobertura do histórico.** [PR #767](https://github.com/welitonsp/quantum-finance/pull/767), SHA `a08ae35240d5ff442b3a9d3f4b4a0b510b629139`, Vercel `dpl_7aWXqCgKtY9MHyGEbcFszKDSQL8w`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48288333526/job/148253770942) passaram sem repetição; a suíte de estados vazios passou com 17 testes.

**Saldo de partida.** No Supabase, o Gêmeo só inicia o cálculo a partir do saldo geral quando a leitura do dia cobre todas as contas e a parcela sem conta. Uma falha ou leitura parcial não vira R$ 0 nem usa o saldo de abertura. A simulação e o resultado anterior são retirados até o dado voltar. Saldo explícito zero ou negativo continua válido. O total geral mantém a composição atual de ativos e não é uma medida de dinheiro livre para gastar; reservas, liquidez e compromissos precisam de avaliação própria. Não altera o contrato do Firebase legado, a Central de Simulação ou o banco.

**Publicação do saldo de partida.** [PR #768](https://github.com/welitonsp/quantum-finance/pull/768), merge `d3e070166d8935cec73cb36ff0e8ee678e1c168d`, deploy de produção `dpl_CkBVyihJXkspLYoEvPqpqzWpjcUk` confirmado no domínio oficial.

**Estado das fontes de compromissos (em homologação).** O Gêmeo não calcula se recorrências, dívidas ou cartões estiverem no carregamento inicial, se ocorrer falha conhecida na consulta de recorrências/dívidas ou se a lista de cartões não estiver confirmada. Listas vazias com sucesso são válidas. A perda de prontidão desmonta o simulador, termina o worker e limpa o resultado antes do recálculo. Este recorte não muda fórmulas, fontes de receita, a Central de Simulação ou o banco. O recorte não prova completude de listas de recorrências/dívidas sujeitas a limites da API, nem comprova saldo de fatura junto ao emissor.

**Publicação do estado das fontes.** [PR #769](https://github.com/welitonsp/quantum-finance/pull/769), merge `44a719ccc9f324fc10834d564ca47c76f5630eaa`, Vercel `dpl_83hXgbCSc3iwUr7j2iSZTFfBQpUm`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48294762099/job/148274483064) passaram sem repetição.

**Cobertura das recorrências (em homologação).** No Supabase, compara a [contagem exata](https://supabase.com/docs/reference/javascript/select) no mesmo pedido com o total de linhas recebidas e os IDs únicos. Durante uma nova leitura ou sem prova de completude, o Gêmeo não calcula. Uma resposta vazia com contagem zero é válida. Outras telas continuam recebendo as recorrências do mesmo modo; o novo sinal só é consumido pelo Gêmeo. Dívidas e comprovação de faturas pelo emissor ficam fora deste recorte.

**Publicação da cobertura das recorrências.** [PR #770](https://github.com/welitonsp/quantum-finance/pull/770), merge `7d980b914b216c7b8452c31b15fbd3e67ace06e2`, deploy READY `dpl_HwWt69mEjheoos8ZKPxWgKwHLW7p`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48302733114/job/148302546735) passaram sem repetição.

**Cobertura das dívidas (em homologação).** O Gêmeo no Supabase passa a exigir contagem das dívidas e linhas com IDs únicos da mesma consulta, como para recorrências. Vazio explícito é válido; falta de cobertura ou troca de conta não reaproveita a projeção anterior. A lista continua visível no módulo de dívidas. Não redefine a projeção, a confirmação de faturas nem os totais de outras telas.

**Publicação da cobertura das dívidas.** [PR #771](https://github.com/welitonsp/quantum-finance/pull/771), merge `43ab27c04dc9a79e7b1702fd6e3f81ccf2215e8f`, Vercel READY `dpl_5Fa9fwfDNr1Vn9B7HifB1mVGCK32`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48307985136/job/148321481814) passaram sem repetição.

**Histórico no Centro de Simulação (em homologação).** O Centro recebia lançamentos e podia calcular com histórico parcial, filtrado no servidor, indisponível ou ainda carregando, ao contrário do Gêmeo. Agora espera confirmação do histórico antes de calcular e cancela a simulação pendente se perder cobertura. Recuperação recalcula em vez de reaproveitar a projeção anterior. Não altera o recorte de lançamentos exibidos, o saldo de partida, a classificação de movimentações ou a fórmula; essas premissas ainda requerem comparação.

**Publicação do histórico no Centro.** [PR #772](https://github.com/welitonsp/quantum-finance/pull/772), merge `f5f5219f79e629c136957f0ef9ff211e4c6e1245`, Vercel READY `dpl_ACmLGpzjbSvKb2Ui7BRkFehf4LKm`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48312389593/job/148338493590) passaram sem repetição.

**Saldo de partida do Centro (em homologação).** O Centro deixa de usar R$ 0 quando falta saldo. Centro e Gêmeo compartilham o mesmo critério de saldo geral de partida; no Supabase, exige confirmação em Geral. Cálculo pausa e o resultado anterior é retirado quando o saldo não está disponível; zero explícito e saldo negativo continuam válidos. Não altera a composição do saldo nem o período, o conjunto de lançamentos ou as fórmulas das simulações.

**Publicação do saldo de partida no Centro.** [PR #773](https://github.com/welitonsp/quantum-finance/pull/773), merge `42d1d657f4dfbd072949131c4904ad5afd316052`, Vercel READY `dpl_9DBHNWSStFXTruXzxnR9x2LGki6N`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48316473667/job/148353065279) passaram sem repetição.

**Receitas e despesas do Centro (em homologação).** A média da simulação usa a classificação do orçamento: não contabiliza transferência, pagamento de fatura, aporte ou resgate como receita/despesa operacional. Mês com apenas esses movimentos não dilui a média. Um conjunto só com movimentos excluídos não gera projeção. Não altera saldo, modelo, período filtrado, identificação de rendimento nos classificadores compartilhados ou o Gêmeo; a convergência entre as duas telas continua em análise.

**Publicação da classificação no Centro.** [PR #774](https://github.com/welitonsp/quantum-finance/pull/774), merge `95ab309d9cafa18d9bf4d3c4389575140c269d8a`, Vercel READY `dpl_B7kMT5DnUdLDir95SzwRMEiiSs15`. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48325638532/job/148385415905) passaram sem repetição.

**Publicação da classificação no Gêmeo.** [PR #775](https://github.com/welitonsp/quantum-finance/pull/775), merge `79a9ba1a84f2f38cb1d21b33197ebd01c98668b5`, Vercel READY `dpl_Ac2kUsbzwGC58PpekuaLk18WpU2c` no domínio oficial. [65 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48328917978/job/148395979904) passaram sem repetição; 30 testes locais na suíte focada. A mudança não alterou compromissos, saldo, janela nem fórmulas.

**Recorte histórico (corrigido no Centro).** Antes do #777, `App.tsx` entregava `displayedTransactions` ao Centro (mês/ano e módulo selecionados em `useFinancialData`) e `allTransactions` ao Gêmeo. As duas telas aceitam o mês atual no agrupamento. O teste de navegador reproduziu o problema com receitas fictícias de R$ 1.000 no mês passado e R$ 100 no atual. Com o histórico geral ligado ao Centro, a média de R$ 550 permaneceu igual ao trocar o mês no cabeçalho. O texto da Base de Cálculo esclarece que o mês em curso ainda entra quando há lançamentos. Permanece pendente decidir o tratamento de mês incompleto e verificar as datas do gráfico separadamente; não houve alteração de saldo, fórmulas, compromissos nem no Gêmeo.

**Publicação do histórico geral no Centro.** [PR #777](https://github.com/welitonsp/quantum-finance/pull/777), merge `dde7ade4a3e5c8b1baf0a9d29afb0692a47de12e`, produção READY `dpl_cYBDiFKMQkPULt5HVDnyXojwYhyU`. [66 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48346424998/job/148458937897) passaram sem repetição.

**Datas do gráfico do Centro.** A projeção parte do saldo de hoje. Com relógio fixado em dezembro/2026 e o cabeçalho em maio/2026, o gráfico rotulava o primeiro mês futuro como Jun/26. Após ancorar o eixo no calendário atual, ele mostra Jan/27 e não muda ao trocar o mês do cabeçalho. Fórmulas e janelas inalteradas.

**Publicação das datas do Centro.** [PR #778](https://github.com/welitonsp/quantum-finance/pull/778), merge `10bd74f5ac74dbac4a0f18339db4665f6743b6bf`, Vercel READY `dpl_7X7qoBAMxbyG3dA1NHwePahyVmvT` no domínio oficial. [66 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48354240054/job/148487458460) passaram sem repetição.

**Datas do gráfico do Gêmeo.** Reprodução independente: em dezembro/2026 com maio/2026 no cabeçalho, o gráfico mostrava Jun/26 como primeiro mês futuro. Com o eixo ancorado em hoje, mostra Jan/27 e preserva o rótulo ao navegar pelos meses. Compromissos, saldo, histórico e fórmulas inalterados.

**Publicação das datas do Gêmeo.** [PR #779](https://github.com/welitonsp/quantum-finance/pull/779), merge `c789a2ace48d42a2de227d3ad6dd819a6c07ba31`, Vercel READY `dpl_29KUMn5iYfi4gRZC1zGggubGmGXz` no domínio oficial. [66 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48360147029/job/148508334138) passaram sem repetição.

**Mês em curso nas médias do Centro.** Em 9/12/2026, R$ 1.000 em novembro, R$ 100 em 5/12 e R$ 200 em 28/12 viravam média de R$ 650. O Centro passa a usar apenas o histórico de meses encerrados (R$ 1.000 no ensaio), sem extrapolar o mês aberto ou somar os lançamentos futuros dele. Sem receitas/despesas de mês encerrado, explica por que não projeta. Não altera filtros do restante do app nem o cálculo do Gêmeo.

**Publicação dos meses encerrados no Centro.** [PR #780](https://github.com/welitonsp/quantum-finance/pull/780), merge `6ef651f20cf40c95a780b4364d7e4e6dd6c6cb0c`, Vercel READY `dpl_BHYGf7CjjSPEpT66ux2PYiGE3W5P` no domínio oficial. [66 testes de navegador](https://github.com/welitonsp/quantum-finance/actions/runs/48367837002/job/148536237764) passaram sem repetição.

**Mês em curso nas médias do Gêmeo (em homologação).** Em ensaio de 9/12/2026, R$ 1.000 em novembro, R$ 100 em 5/12 e R$ 200 em 28/12 davam média de R$ 650. A média histórica passa a R$ 1.000. Só mês aberto, sem compromissos, não gera projeção. Com salário mensal confirmado de R$ 5.000 e R$ 200 de gasto avulso no mês aberto, o cenário continua simulando o salário sem usar o gasto avulso como média mensal. Os lançamentos continuam disponíveis para a projeção das parcelas de cartão; o corte afeta apenas o histórico das médias. A revisão do que cada modelo representa é uma etapa separada.

**Histórico do Gêmeo e classificação (em homologação).** Transferências internas, pagamentos de fatura, aportes e resgates ficam fora da base histórica de receitas e despesas, conforme o classificador do orçamento, antes de agrupar por mês. Um mês só com esses movimentos não dilui as médias. Sem movimentos operacionais ou compromissos confirmados, a tela não simula; recorrências, dívidas, cartões, saldo de partida, janela e fórmula mantêm os contratos anteriores.

**Publicação do #781.** [PR #781](https://github.com/welitonsp/quantum-finance/pull/781) mesclado em `32edfb333ee31bc34ec4ac8552abc28d4cc8bb55`. Vercel [READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/6cCKmUFJQvexoBHUp8fHU8YhtdDe), alias `quantum-finance-pi.vercel.app` associado ao SHA. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48377875357) e Security passaram; [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48381482734) ainda em execução na consulta, não declarado aprovado.

### Gêmeo e Centro · Convergência da base histórica (em revisão)

Baseline `32edfb3`, branch isolada `fix/simulation-history-convergence`. A leitura de `SimulationCenter.tsx`, `GemeloFinanceiro.tsx`, `useGemeloData.ts` e `workers/monteCarloWorker.ts` confirmou que as telas compartilham o worker mensal e seus controles, mas não o modelo de entrada. Centro estima fixas/variáveis em 65/35 do histórico; Gêmeo prioriza receita recorrente e despesas recorrentes, pagamentos de dívidas e parcelas de cartões, com residual histórico. Não equiparar os resultados quando as premissas são diferentes.

Reprodução sintética em 09/12/2026, com rotinas históricas extraídas do código e conversor substituído apenas para inteiros em reais: receita de R$ 1.000 em novembro e registro v2 de outubro sem `value_cents` (campo legado presente) produziam R$ 1.000 no Centro e R$ 500 no Gêmeo; receita válida de R$ 1.000 em documento legado produzia ausência de projeção no Centro e R$ 1.000 no Gêmeo. A divisão independente de uma despesa média de 10 centavos em 65/35 produzia 7 + 4 = 11 centavos.

A função compartilhada `simulationHistory.ts` usa o classificador do orçamento, meses encerrados e `getTransactionCentavos`; registro operacional relevante sem valor válido pausa as duas telas com aviso, desmontando o simulador e o worker. Zero explícito continua válido; legado é lido pela conversão canônica, v2 inválido não usa o campo legado. Fora da base histórica, o recorte não muda. A divisão estima 65% e atribui o residual à parcela variável (7 + 3 = 10). Não altera saldo inicial, horizonte, execução do worker, fontes de compromissos nem contratos do banco.

**Evidência:** oito ensaios lógicos sintéticos da função proposta passaram (v2 inválido, legado válido, canônico, zero explícito, mês aberto, transferência, centavos e vazio). Dez regressões React/Vitest adicionadas em `src/__tests__/emptyFinancialDataStates.test.tsx`, inclusive desmontagem/recuperação das duas telas e bloqueio do fallback de compromissos com histórico inválido. Suíte completa não executada localmente: ambiente sem checkout completo/dependências e sem acesso de rede ao GitHub; aguarda CI do PR. Não é homologação de interface nem publicação.

**Próximos recortes:** testar receita recorrente parcial versus outras receitas históricas; conferir dupla contagem e duração de dívida/parcelas no horizonte; verificar se cortes e inflação sobre despesas contratuais representam corretamente os cenários. São hipóteses de auditoria, não falhas já corrigidas. Preservar a distinção entre histórico vazio e fonte indisponível, não impor igualdade de P50 sem premissas idênticas. Nenhuma migration, dado real ou contratação.

**Publicação e homologação do #782.** [PR #782](https://github.com/welitonsp/quantum-finance/pull/782) integrado em `a9e9649b69305ff91e9005e337b6e3c0db8f96a3`, [Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/ioSB1ZgtkhnXzfNBhTFk9UMXez8d) com alias oficial verificado. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48384168537): 3.071 testes da suíte principal (47 na suíte de estados financeiros, incluindo 10 novas regressões), 227 Firestore Rules em job/etapa própria e 66 E2E. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48395568219), Security e Lighthouse report-only aprovados; [log E2E pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48395568219/job/148635540865) registra 66 aprovados. O #781 também teve CI pós-merge aprovado.

### Gêmeo · Composição de receitas (auditada; correção de transparência em revisão)

Baseline `a9e9649`. Revisados `GemeloFinanceiro.tsx`, `useGemeloData.ts`, `simulationHistory.ts`, `Transaction`, `RecurringTask`, mapeamento Supabase `transactionRepoSupabase.ts`, materialização Firebase `executeScheduledRecurrents`, SQL versionado `20261120000026_recorrente_um_toque.sql` e `20261128000030_recorrente_conta_dia_util.sql`. Nenhuma consulta a dados reais ou alteração no banco.

**Reprodução:** execução isolada da expressão de seleção de receita extraída do componente, com cinco entradas sintéticas: recorrência mensal de R$ 5.000 + histórico de R$ 5.000 resulta em R$ 5.000; recorrência de R$ 5.000 + histórico de R$ 6.000 resulta em R$ 5.000 tanto quando a diferença é receita complementar quanto quando o salário histórico era R$ 6.000 e foi reduzido. Sem recorrência, histórico de R$ 6.000 resulta em R$ 6.000; sem histórico, recorrência de R$ 5.000 resulta em R$ 5.000. Somar os totais geraria até R$ 11.000, e usar o maior total assumiria incorretamente que salário antigo persiste. A subestimação é possível quando há fontes distintas, mas não é identificável com segurança pela agregação.

**Bloqueio de integridade:** o contrato de transações entregue ao frontend contém `isRecurring` e não contém ID da tarefa que originou o lançamento. Os agendadores consultados copiam descrição, tipo, categoria e valor e marcam o booleano, sem persistir esse vínculo; a RPC versionada de um toque marca o booleano e atualiza o último mês. Descrição, valor, categoria, conta e mês não constituem identidade inequívoca; recorrências podem mudar, ser canceladas, ter homônimos ou coincidir com importações. Não somar automaticamente valores nem substituir a renda atual por média histórica superior. A resolução numérica exige contrato rastreável e regra de produto para fontes complementares/ocasionais; futura alteração do banco depende de autorização própria.

**Correção comprovada:** na branch `fix/gemelo-income-source-transparency`, a tela mostra a receita mensal efetivamente enviada ao worker antes de ajustes e a média histórica separada (ou ausência de histórico). Explica a prioridade da recorrência e que receitas complementares podem ficar de fora; sem renda recorrente positiva, identifica a média como estimativa. Preserva centavos e máscara de privacidade; não altera fórmula, saldo, recorrências, dívidas, cartões nem worker. Seis testes React/Vitest acrescentados (três cenários com recorrência, fallback histórico, ausência de histórico e privacidade). Aguardando execução integral pelo CI; ensaio lógico isolado não substitui homologação. Próxima frente independente: duração e dupla contagem de dívidas/parcelas; composição automática continua aberta.

**Publicação do #783.** [PR #783](https://github.com/welitonsp/quantum-finance/pull/783) integrado em `adff7ccbe2fd4d0fd97ad7f76b5403dc6fdbd98e`. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48402344035) aprovado: 3.077 testes principais, 227 regras Firestore em etapa própria e 66 E2E; 53 testes de estados financeiros incluem seis novos. Três falhas iniciais de asserção por espaço não separável em BRL corrigidas em `acf2550`, sem alteração monetária. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48405941773), Security e Lighthouse report-only aprovados. [Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/FryzotiYWpYk1u8GmzHkTCpt3okB), SHA e alias oficial confirmados. Avisos Node 20 e setup-java v4 registrados, não impeditivos.

### Gêmeo · Integridade das despesas projetadas (prazo das dívidas em revisão)

Baseline `adff7cc`. Revisados `useGemeloData.ts`, `GemeloFinanceiro.tsx`, `workers/monteCarloWorker.ts`, `useDebts.ts` e `cardProjection.ts`. O Gêmeo usa a PMT das dívidas ativas a partir de saldo, juros e parcelas restantes, agrega a média de faturas futuras e despesas recorrentes, e calcula residual histórico não negativo. O worker recebe um fixo único para todos os meses, sem prazo. 

**Reprodução:** execução da função mensal extraída do código (somente anotações TS retiradas), renda de R$ 5.000/mês, saldo inicial zero, dívida de duas prestações de R$ 1.000, horizonte 24 meses, demais despesas, ruído, inflação e ajustes zerados. P50 anterior R$ 96.000 contra R$ 118.000 quando se descontam apenas duas parcelas; excesso de despesa estimada R$ 22.000.

**Correção:** `fix/gemelo-finite-debt-payments` conserva PMT e prazo de cada dívida ativa com prestação positiva. Envia termos separados, retira sua soma do fixo permanente, mantém residual histórico calculado sobre compromissos iniciais; worker aplica prestação apenas nos meses 1 até o número de parcelas restantes, mantendo as regras de ajustes anteriores. O Centro e contrato 30d não enviam termos e conservam comportamento. A tela explica o início no próximo mês e a natureza estimada, não calendário exato. Seis ensaios executados no motor extraído após a mudança: duas parcelas, dois prazos independentes, legado sem termos, termo encerrado, horizonte curto e fixo permanente; todos passaram. Oito regressões adicionadas (seis pelo handler real do worker e duas React de payload/quitadas/inativas/residual); CI ainda não executado. Sem checkout local integral.

**Fronteiras restantes:** faturas futuras são agregadas pela média dos períodos positivos e repetidas por todo o horizonte, inclusive lacunas; duração é problema comprovado, mas a correção precisa tratar competência de início versus fechamento, vencimento e faturas atuais/fechadas sem contabilizar pagamentos duas vezes. A correção desta branch não modifica cartão. O residual histórico atual é max(0, histórico de despesa − compromissos iniciais); essa compensação não prova correspondência individual e pode subestimar consumo quando os compromissos não constam do histórico, ou superestimar ao incluir despesas antigas já cessadas. Ausência de ID recorrência–lançamento e vínculos equivalentes impede deduplicação inequívoca; não aplicar pareamento por descrição/valor. A PMT é estimativa mensal a partir do próximo mês, não calendário contratual exato, e arredondamentos de amortização e juros/inflação/corte de contratos exigem auditoria separada. Nenhum dado real, migration ou serviço pago.

**Publicação do #784.** [PR #784](https://github.com/welitonsp/quantum-finance/pull/784) integrado em `eb10853683d7cab8187be1ca73cf700a5fe49ff8`. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48409310548) aprovado: 3.085 testes principais (inclui oito novos, seis do worker e dois React), 227 Firestore Rules, 66 E2E. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48416862079), Security e Lighthouse report-only aprovados. [Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/3jvP9ENcwM1DyUMKiit55vtUptfo), SHA e alias oficial confirmados.

### Gêmeo · Faturas futuras finitas (em revisão)

Baseline `eb10853`. Revisados `useGemeloData.ts`, `GemeloFinanceiro.tsx`, `workers/monteCarloWorker.ts`, `cardProjection.ts`, contratos `Transaction`/`CreditCardWithMetrics` e testes de faturas existentes. O Gêmeo agregava a média dos meses futuros positivos como gasto fixo permanente. A rotina compartilhada de faturas já agrupa por competência de início da janela e desconta pagamentos vinculados por `paidInvoiceMonth`, excluindo registros cancelados e faturas líquidas zeradas. Uma competência de início de janeiro fecha em fevereiro; vencimento posterior ao dia de fechamento ocorre em fevereiro, caso contrário em março, conforme `closedInvoiceDueDate`.

**Reprodução:** motor mensal extraído do código (retiradas apenas anotações TS), saldo inicial zero, renda R$ 5.000/mês, faturas futuras líquidas de R$ 1.000 e R$ 2.000 nos meses 2 e 4, horizonte 24 meses, demais gastos e ajustes zerados. O modelo anterior usa média R$ 1.500 repetida 24 vezes: P50 R$ 84.000, em vez de R$ 117.000. Extrapolação de R$ 33.000.

**Correção:** branch `fix/gemelo-finite-card-invoices`. Novo helper `futureInvoiceDueMonth` reutiliza a convenção de vencimento existente; sem dia válido, estima mês de fechamento e informa essa limitação. O hook agrega os líquidos por deslocamento de mês civil relativo a hoje; o worker recebe programação opcional e desconta cada valor somente no mês correspondente, preservando lacunas e horizonte. O fixo permanente não inclui a média do cartão; a média permanece referência do resultado base e da compensação residual histórica, não uma nova política de deduplicação. A interface esclarece que a programação é apenas de faturas futuras e que faturas atuais e fechadas não integram este cálculo. O Centro e o forecast de 30 dias conservam contrato anterior. O corte e a inflação existentes continuam aplicados aos gastos da simulação; sua adequação a compromissos contratuais permanece pendente.

**Validação:** cinco ensaios do motor extraído corrigido passaram (lacunas e fim, horizonte curto, ausência de cartão, combinação com dívida e fixo, soma de centavos coincidentes). Nove regressões acrescentadas: cinco do handler real e quatro React (três convenções de vencimento, incluindo fallback; pagamentos parciais/integrais, cancelamentos, agregação de cartões e exclusão da fatura atual). Aguardam CI; não houve checkout local completo. Sem dados reais, migrations ou serviços pagos.

**Fronteiras restantes:** a inclusão das faturas atuais/fechadas e vencidas requer política de saldo inicial, pagamento efetivo e sobreposição com histórico; o modelo mensal não confirma saldo no emissor nem é um calendário diário. Mantidas as regras de elegibilidade de cartão do baseline. A vinculação inequívoca de recorrências e dívidas aos lançamentos históricos segue necessária para deduplicação, assim como revisão de ajustes macro, calendário exato de dívidas e unificação de cenários.

**Publicação do #785.** [PR #785](https://github.com/welitonsp/quantum-finance/pull/785) integrado em `ba350aaa12f609f85e55eb6fa225f0356d247e89`. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48420658170) aprovado: 3.094 testes principais (nove novos), 227 Firestore Rules, 66 E2E. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48424786594), Security e Lighthouse report-only aprovados. [Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/4fddgHVF8XGSh7rnF7Hgy6uUnSeV), SHA e alias oficial confirmados.

### Gêmeo · Faturas atuais e fechadas (em revisão)

Baseline `ba350aa`. Revisados `App.tsx`, `useFinancialData.ts`, `useAccounts.ts`, `useAccountsSupabase.ts`, `useCreditCards.ts`, `transactionUtils.ts`, `cardProjection.ts`, `useGemeloData.ts`, `GemeloFinanceiro.tsx`, `simulationHistory.ts` e SQL versionado `20261203000037_transferencia_datada.sql`. Nenhuma leitura de dados reais nem verificação do schema implantado. A entrada do Gêmeo vem de `moduleBalances.geral.saldo`, não do patrimônio líquido. No caminho Supabase com módulo geral e caixa confirmado, a RPC `cash_position` soma entradas e desconta saídas sem cartão ou pagamentos vinculados de fatura até hoje, enquanto compras no cartão não reduzem o caixa. No caminho legado, o saldo acumulado desconta compras registradas e exclui quitação vinculada para evitar duplicidade de consumo. Portanto não é seguro tratar as duas bases como caixa. A programação de futuras já existente pode sobrepor o saldo legado; não ampliar esse problema nem retirar a programação já homologada sem reconciliar a base.

**Correção:** branch `fix/gemelo-current-closed-invoices`. `App.tsx` identifica explicitamente a base de caixa somente com Supabase, módulo geral, snapshot confirmado e saldo sem conta disponível. Ausência do sinal mantém a política anterior. O hook reutiliza os líquidos da fatura atual e da última fechada ainda a vencer conforme `projectCardInvoices`; a programação inclui esses valores apenas com caixa confirmado, preservando pagamentos vinculados, faturas futuras e a média futura usada no residual histórico. Compromissos do mês corrente são acumulados uma vez no primeiro ponto futuro; o saldo observado de hoje não é modificado. Isso é uma aproximação mensal, não garantia de caixa diário. Fatura atual sem vencimento válido usa fechamento estimado conforme #785; fatura fechada sem vencimento válido ou vencida não é acrescentada automaticamente. A presença de saldo local fechado não verificável é sinalizada, sem inferir inadimplência no emissor. A interface explicita a limitação do legado e o risco de sobreposição das futuras, e mascara valores no modo privacidade.

**Ensaios executados:** três casos na lógica extraída de `projectCardInvoices` e `useGemeloData` (anotações TS removidas, data fixa e dependências simples simuladas), sem execução do ambiente React completo. Em 12/12/2026, fatura fechada R$ 1.000 menos pagamento vinculado R$ 400, atual R$ 2.000 e futura R$ 300: caixa confirmado programa R$ 2.600 no mês 1 e R$ 300 no mês 2; legado mantém somente R$ 300 no mês 2; fatura totalmente quitada resulta em programação vazia. Os três casos passaram. Cinco regressões React adicionadas, aguardando CI: caixa confirmado e saldo inicial preservado, fatura atual sem histórico, legado, quitação/vencida e máscara de privacidade.

**Limites:** não resolve a sobreposição do histórico de consumo com compromissos conhecidos, pagamentos vinculados com data futura, nem o saldo legado já reduzido por compras parceladas. O tratamento de pagamentos realizados externamente precisa de evidência de conciliação; não se presume atraso. Não houve alteração no banco, migration em produção, uso de dados reais ou contratação de serviços. Eventuais mudanças de schema necessárias em etapas posteriores devem ser versionadas, testadas isoladamente e precedidas de avaliação de impacto.

**Publicação do #786.** [PR #786](https://github.com/welitonsp/quantum-finance/pull/786) integrado em `0f3036361e482f1d66c978dc2b726714d90e82c0`. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48428036735) aprovado: 3.099 testes principais (cinco novos), 227 Firestore Rules, 66 E2E. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48432116397), Security e Lighthouse report-only aprovados. [Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/HB7dBo8oqUjQFeeiJhLMU1W5t563), SHA e alias oficial confirmados.

### Gêmeo · Reconciliação e rastreabilidade — proteção do saldo legado (em revisão)

Baseline `0f30363`. Revisão de `useFinancialData.ts`, `useAccounts.ts`, `useAccountsSupabase.ts`, `useCreditCards.ts`, `transactionUtils.ts`, `GemeloFinanceiro.tsx`, `useGemeloData.ts`, configuração de backend, tipos e referências do fluxo recorrente. Consulta autenticada Supabase somente a metadados (information_schema, pg_class, pg_policy, pg_constraint e pg_proc); nenhuma consulta a linhas financeiras ou usuários. A definição implantada de `cash_position(date)` confirma a semântica da migration versionada: saídas de caixa sem cartão ou quitação vinculada até hoje, com data de abertura por conta. No legado o saldo acumulado subtrai compras de cartão registradas inclusive datadas no futuro, exclui pagamentos de fatura, soma saldos de contas sem data de abertura equivalente. Não é uma base de caixa conciliada.

**Reprodução:** trecho extraído do cálculo legado, com dependências simples simuladas e valores inteiros, receita sintética R$ 5.000 e compra futura de cartão R$ 1.000, sem outras despesas ou ajustes: saldo legado R$ 4.000 antes do vencimento; se o worker subtrair a fatura futura novamente, resultado R$ 3.000, contra R$ 4.000 após a quitação partindo do caixa R$ 5.000. Excesso de R$ 1.000. Não inferir caixa a partir do saldo legado por ajuste global: datas de abertura e composição dos saldos de contas não são equivalentes ao contrato Supabase.

**Correção comprovada:** `fix/gemelo-legacy-card-balance-gate`. O Gêmeo separa a derivação dos compromissos do componente de simulação; se houver programação positiva de faturas futuras sem base de caixa confirmada, apresenta aviso explícito e não monta o motor. Ao perder confirmação, desmonta o motor anterior, termina worker e cancela debounce; ao recuperar confirmação, inicia nova simulação. Legado sem programação futura preserva comportamento, assim como a base de caixa confirmada. Não altera saldo, dados, dashboard, Centro de Simulação ou política de ajuste. Esta é contenção de erro, não reconciliação integral. Pode indisponibilizar temporariamente o Gêmeo para usuários do legado com faturas futuras. Ensaio lógico da guarda extraída confirmou três estados: legado com programação bloqueado, caixa confirmado permitido, legado sem programação permitido. Três novos testes (dois React e um de reprodução no hook de saldo), cinco cenários existentes adaptados (três vencimentos, agregação e legado); CI pendente. Sem checkout integral/CI local.

**Rastreabilidade — evidência do catálogo implantado:** `accounts`, `credit_cards`, `debts`, `recurring_tasks` e `transactions` têm RLS habilitada e políticas de propriedade; políticas MFA presentes. A inspeção de constraints mostra FKs compostas (id, user_id) para conta/cartão e origem/destino; campos de grupo/índice/quantidade/total de parcelamento, competência, `paid_invoice_month`, `fit_id`, `import_hash` e `idempotency_key` presentes. Há checks de forma e faixa para parcelas e competências. Não existem colunas de origem que identifiquem inequivocamente tarefa recorrente ou dívida em transactions. A RPC implantada `mark_recurring_executed` recebe os IDs da tarefa e da transação e valida propriedade/MFA, mas grava apenas `is_recurring` e `last_executed_month`; `run_due_recurring_tasks` insere os lançamentos com booleano, sem persistir ID da tarefa. Não se demonstrou relação inequívoca para amortizações de dívidas. A existência de políticas e constraints não equivale a teste de isolamento RLS nem prova conciliação financeira real.

**Próximo contrato estrutural (pendente, não implementado):** desenhar vínculo de origem estável e competência/evento com validação server-side de propriedade e integridade; preservar rastreabilidade após exclusão de tarefas/dívidas; evitar vínculos forjados via INSERT/UPDATE comum; manter idempotência e atomicidade do agendamento/um toque/registro de amortização; atualizar adaptadores TS, histórico de auditoria, operações de exclusão e testes de dois usuários/MFA. Revisar migração e rollback em ambiente local/isolado, sem backfill por descrição, valor, data ou `is_recurring`. A autorização para mudanças de banco permite preparar migrations quando necessárias, mas esta guarda não exige DDL. Não há migration criada/aplicada neste PR; não foi validada execução SQL isolada de um contrato novo. Pagamentos futuros datados, quitação externa e deduplicação histórica ainda exigem auditoria.

**Publicação do #787.** [PR #787](https://github.com/welitonsp/quantum-finance/pull/787) integrado em `a23b053fc6912310749471b1df883fb94c8876d5`. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48435306040) aprovado: 3.102 testes principais, 227 Firestore Rules, 66 E2E. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48438289755), Security e Lighthouse report-only aprovados. [Deployment Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/DSuaEUtE9tCr8ysPc8NfQP6dJZvg), SHA e alias oficial confirmados.

### Rastreabilidade de recorrências — contrato estrutural (em revisão)

Baseline `a23b053`. Inspeção do catálogo Supabase somente leitura: definições implantadas de `mark_recurring_executed`, `run_due_recurring_tasks`, `recurring_guard_last_executed`, índices de transactions/recurring_tasks e versões de migrations; revisão das migrations versionadas 0026, 0030, QF-H01, MFA AAL2, fluxo OneTouchActionsCard e workflow Supabase SQL (RLS). A confirmação atual não persiste o vínculo; o fluxo do Agente cria a transação antes de marcar a tarefa, em duas operações. O agendador serializa por tarefa, mas não mantém vínculo histórico. Não consultar dados financeiros reais.

**Implementação:** `supabase/migrations/20261209000091_recurring_execution_trace.sql`. A tabela `recurring_execution_links` mantém identidade original da tarefa/transação, competência, valor inteiro em centavos, tipo, descrição/categoria e conta de origem no instante da confirmação. Chave primária (user_id, origin_task_id, occurrence_month); unicidade de origin_transaction_id; FKs compostas com user_id garantem o mesmo proprietário. Referências vivas ficam nulas na exclusão física da tarefa/transação, preservando os IDs originais e snapshots; exclusão de auth.users remove o ledger por cascade. Acesso de clientes somente SELECT com RLS do proprietário e MFA; anon sem acesso; gravação exclusivamente por rotas privilegiadas, com search_path vazio e grants explícitos. Não há backfill nem inferência por descrição/valor/data/booleano.

**Agendador e compatibilidade:** mantém datas ajustadas, conta e assinatura do agendador; relê condições sob trava e registra transação, ledger e marcador na mesma operação, com rollback por tarefa em falha. RPC legada mantém assinatura e MFA, valida tarefa/transação explícitas, propriedade, compatibilidade financeira e situação não excluída. Replay do mesmo par/competência é aceito; vínculo conflitante e competências já executadas sem origem verificável são recusados. O registro legado é distinguido como legacy_confirmation: prova da associação explícita validada, não prova que a transação foi criada pela recorrência. A criação pelo Agente e a marca legada ainda não são atômicas em conjunto.

**Nova RPC:** execute_recurring_occurrence recebe tarefa, competência e snapshot esperado (valor, tipo, descrição, categoria, conta); exige JWT/MFA, propriedade, trava, elegibilidade e vencimento até sete dias à frente. Cria lançamento na data local atual com conta da recorrente, vínculo e marcador atomicamente. Replay com mesmo snapshot retorna a transação ativa original, sem duplicar; recusa conflito de snapshot, exclusão e competência legada consumida. Não ativa no frontend antes da migration autorizada; integração da confirmação humana, tratamento de erro/retentativa, auditoria do Agente e conciliação do fluxo legado são pendências. Não altera valor ou data de transações existentes.

**Validação:** `supabase/tests/rls_recurring_execution_trace.sql` com dados sintéticos, transação e rollback, testa MFA, isolamento de usuários, snapshot divergente, replay, competência legada, proibição de DML do cliente, agendador, FKs compostas e retenção após exclusão. `rls_recorrente_um_toque.sql` adaptado para replay exato e rejeição da reatribuição. O workflow existente usa serviço PostgreSQL 16 descartável, stub de auth, aplica todas as migrations em ordem e executa rls_*.sql. Sem CLI Supabase/psql/Docker no ambiente desta sessão: arquivo versionado segue a convenção do repositório; execução SQL e regressões aguardam resultado do workflow. Não foram executados testes concorrentes de múltiplas conexões nem validação no Postgres 17 real; não declarar homologação antes do CI. Não houve DDL ou alteração de dados em produção.

**Implantação e reversão:** após CI e revisão, validar em ambiente isolado compatível com Supabase, incluindo concorrência, ACLs e advisors, exportação LGPD/exclusão integral do usuário e fluxo antigo de um toque. Verificar backup lógico e janela de manutenção (índices/constraints exigem trava). Aplicar migration em produção apenas com autorização separada. Em falha durante aplicação transacional, rollback integral. Se necessária reversão posterior, desativar nova RPC/integração, restaurar definições anteriores das funções conforme baseline incluindo MFA, preservar ledger para auditoria; não apagar registros de rastreabilidade nem remover constraints sem análise dos dados e plano de reversão aprovado. A integração do Gêmeo não deve somar nem deduplicar automaticamente até existir política de origem e cobertura de histórico validada.

### Hardening de rastreabilidade — #789 (publicado)

**Evidências:** [PR #789](https://github.com/welitonsp/quantum-finance/pull/789) integrado no SHA `10e0bf1`, com [domínio oficial](https://quantum-finance-pi.vercel.app/) confirmado READY no mesmo commit. No HEAD `5226116`, [CI](https://github.com/welitonsp/quantum-finance/actions/runs/48452232163) (66 testes de navegador sem repetição e 10 testes de exportação), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48452232121), [SQL/RLS](https://github.com/welitonsp/quantum-finance/actions/runs/48452232006) e [prévia Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/4YPzk7xjVtvS6rrnTwUWpiREfcrS) aprovados. A raiz e os arquivos JS/CSS da prévia responderam HTTP 200.

**Baseline:** [#788](https://github.com/welitonsp/quantum-finance/pull/788), SHA `8df9aa0`. Aprovados os cinco workflows pré-merge, inclusive [SQL/RLS](https://github.com/welitonsp/quantum-finance/actions/runs/48442177726), MFA e caixa no Supabase descartável. Política restritiva MFA adicionada no commit `fdab79f` corrigiu reprovação inicial. [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48447304574), Security, Lighthouse report-only, SQL/RLS e deployment Vercel READY confirmados. Histórico do Supabase consultado anteriormente sem a migration 0091. Não alterar banco hospedado.

**Auditoria LGPD e correção:** `dataPrivacySupabase.ts` não incluía a nova tabela. Agora exporta `recurring_execution_links` em páginas ordenadas por `origin_task_id, occurrence_month` (chave única por titular sob RLS), mantendo snapshots, IDs de origem e referências nulas, omitindo user_id/import_hash. Antes da implantação da tabela, a coleção é indicada em unavailableCollections conforme contrato existente, nunca inventada. Dois testes unitários cobrem paginação e indisponibilidade. A exportação cliente continua best-effort, não é snapshot transacional nem backup operacional; indisponibilidades são declaradas e a exclusão existente não exige exportação completa. Não declarar conformidade LGPD integral. Teste `rls_excluir_conta.sql` cobre titular AAL2, vínculo histórico após remoção de tarefa, exclusão por delete_my_account e preservação do outro titular, com rollback e dados sintéticos. Confirmar também direitos relativos a backups, retenção e expiração no processo operacional.

**Concorrência e rollback:** `supabase/tests/recurring_trace_concurrency_backup.sh` executa somente no serviço CI descartável em localhost; clona schema migrado em banco de teste. Duas conexões independentes executam mesma RPC, com confirmação de bloqueio por pg_stat_activity e comparação de UUID. Exercita RPC antes do agendador (skip locked) e agendador antes da RPC (reutiliza UUID). Verifica contagem exata de lançamentos e ledger, marcador e centavos. Injeta falha no INSERT do ledger após criação do lançamento; confirma rollback da RPC e subtransação do agendador, remove falha e reexecuta. Não testa atomicidade do antigo fluxo Agente + marcação em duas chamadas, que permanece pendente.

**Backup lógico:** mesma rotina grava dump custom com umask 077 e restaura em banco separado, usando pg_dump/pg_restore da imagem do serviço, sem credenciais externas. Compara fingerprint de usuários sintéticos, tarefas, transações, histórico, ledger, constraints, funções e políticas/ACLs selecionadas; valida leitura AAL2 e bloqueio AAL1 após restore e preservação de referências históricas. Arquivo temporário e bancos de ensaio removidos na limpeza. Não é backup real nem restauração de produção; não demonstra RPO/RTO de produção. Workflow existente recebe etapa explícita após migrations e RLS. CI confirmou a execução da rotina com dados fictícios, sem tocar no banco hospedado.

**Gate operacional para 0091 (separado do merge):** verificar catálogo e migrations pendentes, advisors, janela e espaço para índices/travas, backup lógico protegido com controle de acesso e criptografia fora do repositório, checksum e ensaio de recuperação em instância isolada compatível, RPO/RTO acordados, inventário e retenção LGPD, monitoramento e aprovação explícita. Suspender escritores/agendador conforme runbook aprovado para evitar janela de perda. Aplicar somente migration revisada e transacional, conferir constraints, ACL, MFA, smoke com usuário sintético autorizado e reativar serviços. Se falhar durante migration, rollback integral; se já commitada, não apagar ledger nem restaurar banco inteiro indiscriminadamente (risco de perda de lançamentos posteriores). Desativar rota nova, avaliar diferenças e restaurar definições versionadas anteriores de RPC/agendador com MFA preservado sob autorização, mantendo ledger e marcadores; planejar retomada e reconciliação manual dos eventos no intervalo. A reversão de schema e restauração de produção exigem aprovação própria; não foram executadas. Não publicar RPC na interface antes da validação e autorização de aplicação.

### Gêmeo · Faturas de cartões com limite zero (#791)

[#791 publicado](https://github.com/welitonsp/quantum-finance/pull/791) no SHA `b7ec689`: cartão com limite zero continua tendo faturas a pagar. O Gêmeo considera faturas atuais, fechadas ainda a vencer e futuras, preservando o saldo observado e a pausa por saldo legado ambíguo. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48697032142), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48697032075), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/FW3ULUQsrFQK6CZLVo7LJvqBpLyj) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `62f3d9e`, testes com e sem limite cobriram as faturas a vencer com base de caixa confirmada, a pausa em base legada e o aviso de fatura antiga sem presumir atraso ou quitação. O saldo observado não foi alterado. A página e os arquivos JS/CSS da prévia responderam HTTP 200. Nenhuma alteração em banco, formas de pagamento ou Home. As datas dos pagamentos e a preservação das parcelas nos cenários seguem como verificações separadas.

### Gêmeo · Parcelas fixas nos ajustes de cenário (#793)

[#793 publicado](https://github.com/welitonsp/quantum-finance/pull/793) no SHA `1f60db2`: o Gêmeo mantém os valores nominais das parcelas de dívidas e faturas já assumidas ao simular corte de gastos ou inflação. Os ajustes seguem nos gastos recorrentes e variáveis. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48702272028), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48702272123), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/8uCkjRxceMbpzACGnXFKk2R6UMxp) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `8375d0b`, quatro regressões cobriram corte, inflação, combinação e preservação do efeito sobre despesas ajustáveis. As parcelas continuam limitadas ao prazo conhecido e as faturas à competência prevista. O Centro de Simulação, o banco e a Home não mudaram. HTML, JS e CSS da prévia responderam HTTP 200. A correção de pagamentos de fatura com data futura ou inválida permanece separada.

### Gêmeo · Pagamentos de fatura com data inconfiável (#795)

[#795 publicado](https://github.com/welitonsp/quantum-finance/pull/795) no SHA `fb2ad2d`: o Gêmeo pausa com explicação se houver pagamento de fatura ativo e não nulo com data futura ou inválida, em vez de abater antes da hora. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48707583529), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48707583534), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/2f9M7Z8uyBVpiGSnZxrdTnBWtLJx) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `3b69f22`, as regressões cobriram pagamentos futuros, inválidos, zerados, cancelados e de outro cartão. Na data válida, uma saída já incluída no saldo confirmado não é agendada de novo. Os demais chamadores mantêm o abatimento por competência. A guarda não comprova quitação externa nem programa pagamentos futuros. HTML, JS e CSS da prévia retornaram HTTP 200. Banco e Home não foram alterados.

### Dívidas · Preservação do dia cadastrado na data estimada (#797)

[#797 publicado](https://github.com/welitonsp/quantum-finance/pull/797) no SHA `abb5a7f`: na tela Dívidas, a próxima data estimada respeita o dia cadastrado quando ele existe no mês; o fallback legado no dia 28 só permanece quando a data não existe. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48713011835), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48713011816), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/2ydbGwLepLF35twLvTZBF8J93G1p) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `ea27b7e`, regressões cobriram dias existentes após o dia 28, vencimento estimado hoje, virada do ano, fevereiro curto e bissexto. HTML, JS e CSS da prévia responderam HTTP 200. A data continua estimada: não comprova vencimento contratual, atraso, quitação nem competência de parcelas pagas. Não houve mudança de dados, banco ou Home.

### Dívidas · Data de início no novo cadastro (#799)

[#799 publicado](https://github.com/welitonsp/quantum-finance/pull/799) no SHA `8567fe5`: o cadastro de uma dívida preenche a data civil do aparelho ao abrir o formulário e mantém a data digitada. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48717482679), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48717482678), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/DSmuohpAv46Ua82UdkNMUSFAbzQn) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `9055812`, o ensaio isolado com o componente e dados fictícios reproduziu dois problemas do código anterior: data UTC à noite e reutilização da data ao reabrir depois da meia-noite. As três regressões passaram após o ajuste em America/Sao_Paulo e UTC, inclusive a preservação da data digitada. HTML, JS e CSS da prévia responderam HTTP 200. Vencimento estimado, registros existentes, Home e banco não foram alterados.

### Simulador de Compra · Data inicial no fuso local (#801)

[#801 publicado](https://github.com/welitonsp/quantum-finance/pull/801) no SHA `56ffe2f`: o Simulador de Compra preenche o dia civil do aparelho ao abrir, preserva a edição manual e evita deslocar a primeira parcela para outro mês apenas por diferença de fuso. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48723026243), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48723026228), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/AJBpoSCjWY5FxjLtpkYxuiMi67wQ) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados.

No HEAD `439db52`, compra fictícia de R$ 120 às 22h30 de 10/12, com fechamento no dia 11, foi de Jan/2027 antes da correção para Dez/2026 depois. Escolher 11/12 manualmente continuou levando a Jan/2027. Duas regressões falharam antes; todas as três passaram depois em America/Sao_Paulo e UTC. HTML, JS e CSS da prévia retornaram HTTP 200. Não houve lançamento de compra nem alteração de regra de fechamento, banco ou Home.

### Grupos · Data da nova despesa compartilhada (#803)

[#803 publicado](https://github.com/welitonsp/quantum-finance/pull/803) no SHA `3bf91fe`: Grupos sugere a data civil do aparelho ao abrir uma nova despesa e mantém a edição manual. O rateio não mudou. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48728439109), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48728438992), [prévia Vercel](https://quantum-finance-9op8alvo2-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados. C08 permanece bloqueado.

No HEAD `f41bcc8`, às 22h30 de 10/12 no fuso America/Sao_Paulo, o formulário e a chamada simulada antes usavam 11/12. Após o ajuste, ambos usaram 10/12. Duas regressões falharam antes; as três passaram depois em America/Sao_Paulo e UTC, incluindo data digitada e conservação do valor. HTML, JS e CSS da prévia responderam HTTP 200; produção `dpl_F3263hSiRtFXKdbBEvLnmkpFmZKP` READY no SHA do merge e HTML HTTP 200. Sem lançamentos reais, mudança no rateio, permissões ou banco.

### Metas · Prazo civil da reserva de emergência (#805)

[#805 publicado](https://github.com/welitonsp/quantum-finance/pull/805) no SHA `ab273c3`: a Calculadora de Reserva usa o dia civil do aparelho ao registrar o prazo de uma meta, preservando o número de meses e os valores. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48735072960), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48735072884), [prévia Vercel](https://quantum-finance-h4ab2gehp-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `c9598e1`, em America/Sao_Paulo, uma meta fictícia iniciada em 10/12/2026 às 22h30 recebia 11/06/2027 ou 11/09/2027 para seis ou nove meses. Após a correção, ficou em 10/06 ou 10/09 respectivamente. Duas regressões falharam antes; os três testes passaram depois em America/Sao_Paulo e UTC, incluindo meio-dia, valor-alvo e reserva existente. A regra de adicionar meses não mudou. HTML, JS e CSS da prévia retornaram HTTP 200; produção `dpl_B8fMnmftWw799nDC1QHdEz8FZMd8` READY no SHA do merge e HTML HTTP 200. Nenhuma meta real ou alteração de banco.

### Compras · Dia local no histórico de preços sem agendamento (#807)

[#807 publicado](https://github.com/welitonsp/quantum-finance/pull/807) no SHA `9ee88a2`: novas listas sem data planejada usam o dia civil do aparelho no histórico de preços. A data informada e os valores são mantidos. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48740501891), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48740501797), [prévia Vercel](https://quantum-finance-91zh4dvn3-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `951b1c9`, página, formulário e schema reais com hooks fictícios simularam uma lista sem data agendada criada em 10/12/2026 às 22h30 em America/Sao_Paulo. O preço de R$ 12,34 era registrado no dia 11 e passou ao dia 10. Datas escolhidas, centavos e vínculo à lista de origem mantidos; item sem loja não registra preço. Uma regressão falhou antes, três testes passaram depois em America/Sao_Paulo e UTC. HTML, JS e CSS da prévia HTTP 200; produção `dpl_BDXf6WgHqnTAhF5AjH62RT2A29Ta` READY no SHA do merge e HTML HTTP 200. Sem compras reais, NFC-e ou alteração de banco.

### Desafio de Economia · Último dia no fuso do aparelho (#809)

[#809 publicado](https://github.com/welitonsp/quantum-finance/pull/809) no SHA `8b2f5e0`: o Desafio de Economia usa o dia do aparelho para criar a janela, contar os dias e respeitar o último dia inteiro. A soma de dias não encurta o prazo na mudança de horário. XP e desafios já encerrados não mudaram. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48748157238), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48748157202), [prévia Vercel](https://quantum-finance-sa6ibuqnf-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `78f2188`, a simulação de 10/12/2026 às 22h30 em America/Sao_Paulo reproduziu quatro regressões: início no dia seguinte, fim prematuro no cálculo e na gravação simulada do resultado, e contador adiantado. Um quinto caso em America/New_York reproduziu um prazo um dia mais curto no avanço do relógio. Após o ajuste, os 20 testes passaram em cada um de America/Sao_Paulo, UTC e America/New_York, incluindo o resultado e os 500 XP no dia seguinte apenas no mock. HTML, JS e CSS da prévia HTTP 200; produção `dpl_3kxGfUi45aEhJWcZ9dWvo689UByb` READY no SHA do merge e HTML HTTP 200. Sem registros reais ou mudança de banco.

### Metas · Mesmo prazo no cartão e na estimativa mensal (#811)

[#811 publicado](https://github.com/welitonsp/quantum-finance/pull/811) no SHA `ae80e80`: o cartão e a estimativa mensal de Metas usam a mesma contagem de dias no fuso do aparelho. Prazos e valores cadastrados e fórmulas financeiras foram preservados. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48755283407), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48755283336), [prévia Vercel](https://quantum-finance-5npgiji4k-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `089d6b8`, em America/Sao_Paulo às 22h30 de 10/12/2026, o prazo desse dia antes aparecia como expirado e 11/12 aparecia como hoje. Sete regressões falharam antes; depois, os 24 testes passaram em America/Sao_Paulo e UTC. Incluem prazo hoje/amanhã/expirado, ausência de prazo, timestamp legado, estimativa com os dias corrigidos e atualização em novo render após a virada sem outro snapshot. HTML, JS e CSS da prévia HTTP 200; produção `dpl_4jwAD5NHtZt9n6m2g2Jt4GoxTnSw` READY no SHA do merge e HTML HTTP 200. Nenhuma meta real ou alteração de banco.

### Chat · Datas de hoje e ontem nas propostas pendentes (#813)

[#813 publicado](https://github.com/welitonsp/quantum-finance/pull/813) no SHA `9aafaae`: o chat usa a data civil do aparelho para «hoje» e «ontem» nas propostas pendentes. A confirmação continua obrigatória. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48762729789), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48762730045), [prévia Vercel](https://quantum-finance-69xrxwo6m-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `fb78421`, em America/Sao_Paulo às 22h30 de 10/12/2026, antes «hoje» propunha 11/12 e «ontem» propunha 10/12. Três regressões falharam antes, incluindo a virada de ano. Após a correção, 27 testes passaram em cada um de America/Sao_Paulo, UTC e America/New_York, com transferência na mudança de horário de verão e consultas sem proposta. HTML, JS e CSS da prévia HTTP 200; produção `dpl_5gDtGvXgEvKjgL7JApFkkUAUzW6i` READY e HTML HTTP 200 no SHA do merge. Sem registros reais, chamadas à IA ou mudanças de persistência.

### Projeção · Janela de 30 dias civis para receitas e despesas (#815)

[#815 publicado](https://github.com/welitonsp/quantum-finance/pull/815) no SHA `32b9af7`: as médias de receitas e despesas usadas na projeção consideram 30 dias civis, até hoje no fuso do aparelho. Lançamentos de amanhã não entram antes da virada local. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48769097997), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48769098010), [prévia Vercel](https://quantum-finance-4jjnhfovl-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `fd3bf50`, às 22h30 de 10/12/2026 em America/Sao_Paulo, a janela correta era 11/11–10/12. O teste fictício reproduziu duas falhas: média de despesas R$ 2 em vez de R$ 1/dia e de receitas R$ 5 em vez de R$ 3/dia. Após a correção, 17 testes passaram em cada um de America/Sao_Paulo, UTC e America/New_York, com limites da janela e mudança de horário de verão. As fórmulas, os eventos e as regras de classificação ficaram iguais. HTML, JS e CSS da prévia HTTP 200; produção `dpl_3AGjxbuve9CrjZczLaz8QyZdBFkt` READY no SHA do merge e HTML HTTP 200. Nenhum dado real ou mudança em banco.

### Projeção · Recorrências em todos os meses da janela (#817)

[#817 publicado](https://github.com/welitonsp/quantum-finance/pull/817) no SHA `79f7bd5`: a projeção inclui recorrências em todos os meses cobertos pela janela de 30 dias, mantendo de fora vencimentos além dela. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48776002688), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48776002435), [prévia Vercel](https://quantum-finance-24cqmybdf-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `f2b8407`, uma projeção iniciada em 31/01/2026 antes ignorava uma despesa anual fictícia de R$ 900 em 01/03, último dia da janela. Duas regressões falharam antes, uma anual e outra mensal. Após a correção, os 18 testes passaram em cada um de America/Sao_Paulo, UTC e America/New_York. Incluem o dia seguinte e março fora da janela quando fevereiro é bissexto, além da exclusão da competência já lançada. Fórmulas, valores, faturas e regras de vencimento preservados. HTML, JS e CSS da prévia HTTP 200; produção `dpl_BcWV1uWmrgvQNNGiC5AX91RB8Fv2` READY no SHA do merge e HTML HTTP 200. Nenhum lançamento real ou alteração de banco.

### Projeção · Vencimento de recorrências em dia útil (#819)

[#819 publicado](https://github.com/welitonsp/quantum-finance/pull/819) no SHA `013f2d3`: a projeção usa a regra cadastrada de antecipar ou postergar para dia útil sem trocar a competência. Não altera o agendador ou lançamentos. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48787367085), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48787367118), [prévia Vercel](https://quantum-finance-nn4jwm7d0-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `f510d44`, 22 testes passaram em cada um de America/Sao_Paulo, UTC e America/New_York. A cobertura inclui virada de mês, fins de semana, feriados fixos e móveis e o limite de 30 dias. O cálculo espelha o calendário nacional e bancário do SQL versionado; não inclui feriados estaduais ou municipais. O comportamento sem ajuste permanece igual. HTML, JS e CSS da prévia HTTP 200; produção `dpl_39VhNFtFsNd5Ciii2YWprqyQxFNo` READY no SHA do merge e HTML HTTP 200. Nenhum lançamento real ou alteração de banco.

### Gêmeo Financeiro · Descarte de resultados anteriores (#820)

[#820 publicado](https://github.com/welitonsp/quantum-finance/pull/820) no SHA `1c2e64f`: quando as entradas mudam, o Gêmeo oculta o resultado anterior enquanto recalcula e descarta respostas atrasadas. Se o cálculo falhar, a tela informa a falha e permite tentar novamente. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48796077970), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48796077958), [prévia Vercel](https://quantum-finance-m8ovinkp5-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `3b34c18`, a suíte do GitHub aprovou os três novos cenários do Gêmeo: resposta atrasada de execução cancelada, ocultação imediata e mudanças sucessivas de entradas, e falha com nova tentativa. A implementação cancela o cálculo anterior e só renderiza gráfico e probabilidade da execução atual. Fórmulas e registros preservados. HTML, JS e CSS da prévia HTTP 200; produção `dpl_BPVSGou62tfRwa9zHWaHYSZZazhz` READY no SHA do merge e HTML HTTP 200. Sem alterações de banco ou dados reais.

### Centro de Simulação · Descarte de resultados anteriores (#823)

[#823 publicado](https://github.com/welitonsp/quantum-finance/pull/823) no SHA `1e0e010`: o Centro de Simulação oculta gráfico e valores antigos ao recalcular, descarta respostas atrasadas e permite tentar novamente em caso de falha. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48806941259), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48806941272), [prévia Vercel](https://quantum-finance-6kknj4uzm-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `c6fe3a0`, o CI aprovou as três regressões do Centro: resposta atrasada, mudanças sucessivas com retorno ao cenário inicial e falha seguida de nova tentativa. Os cálculos anteriores são cancelados e apenas a execução atual pode exibir resultados. Fórmulas, fontes e registros preservados. HTML, JS e CSS da prévia HTTP 200; produção `dpl_8Upu694QHNcfPfEXsVvUsB33YRnC` READY e HTML HTTP 200 no SHA do merge. Nenhum dado real ou alteração de banco.

### Simulação mensal · Precisão em centavos (#824)

[#824 publicado](https://github.com/welitonsp/quantum-finance/pull/824) no SHA `4964a49`: o motor mensal do Gêmeo Financeiro e do Centro de Simulação preserva centavos acima do limite anterior (aprox. ±R$ 21,47 milhões) e retorna aviso para valores fora do intervalo seguro, sem alterar as fórmulas. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48817272877), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48817272901), [prévia Vercel](https://quantum-finance-fpysv7jah-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `40dd07e`, 24/24 testes passaram em America/Sao_Paulo e em UTC. Com o motor anterior, as 9 novas regressões falharam e os 15 testes existentes passaram. A prévia e a publicação `dpl_BCjj4oM8UdwzMduFCarXWwxR6kBm` retornaram HTTP 200 para HTML, JS e CSS. A correção não exige dados reais, alterações no banco ou mudanças nas fórmulas; C04 e item 12 permanecem abertos.

### Simulação mensal · Sobrevivência ao longo da trajetória (#828)

[#828 publicado](https://github.com/welitonsp/quantum-finance/pull/828) no SHA `05d57aa`: o motor antes contabilizava como sobrevivente qualquer trajetória com saldo final positivo, mesmo com déficit inicial ou intermediário. A correção exige saldo não negativo desde o início e em cada fechamento mensal; zero significa ausência de folga, não saldo devedor. A interface do Gêmeo e do Centro explicita a granularidade mensal, sem prometer avaliação intramês. Cinco regressões determinísticas verificam recuperação após déficit, saldo inicial negativo, zero inicial/intermediário/final e cenário positivo. Percentis, valores e fluxo de 30 dias preservados. [CI pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48839249829), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48839249768) e [Vercel Preview](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/9eB2H92XL9hSARiCyt96ReKQQTJY) aprovados; [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48844992928), [Security pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48844993154), [Lighthouse (informativo)](https://github.com/welitonsp/quantum-finance/actions/runs/48844992882) e [produção Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/DYpkvAALEmFaKDnNDucm8J9AZfiR) confirmados; C04 e item 12 permanecem abertos.

Na atualização da branch, o CI falhou durante a instalação de Firebase Tools devido a HTTP 404 do pacote transitivo bare-fs 4.10.0. A repetição dos jobs falhos foi aprovada, sem mudança de dependências ou flexibilização de testes. HEAD homologado `79e3b5b`. Nenhuma migration executada.

### Projeção de 30 dias · Fluxo de caixa sem ruído artificial (#829)

[#829 publicado](https://github.com/welitonsp/quantum-finance/pull/829) no SHA `1d5a560`: a projeção diária deixa de injetar volatilidade de R$ 10 quando o histórico indica desvio zero e limita a despesa simulada a valores não negativos, impedindo que ruído seja contabilizado como receita. Quatro regressões cobrem ausência de fluxo, fluxo determinístico, despesas com média baixa e vencimentos que causam déficit intermediário. Critério diário de risco e eventos preservados. O truncamento da distribuição no zero pode elevar a despesa média simulada em cenários de alta volatilidade; continua sendo estimativa, não calibração estatística definitiva. [CI e Playwright pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48845117216), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48845117230), [Vercel Preview](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/69ycNJgvUPikcdvKQRBaARoNqFhR), [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48849621216), [Security pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48849621211), [Lighthouse (informativo)](https://github.com/welitonsp/quantum-finance/actions/runs/48849621263) e [produção Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/7jDmdNv1SJnCvWC41o3UoVG2netY) confirmados; C04 e item 12 permanecem abertos.

HEAD homologado `8b3ce6d`, atualizado após #828 com resolução do conflito de documentação. Nenhuma alteração de banco. Os estados READY foram consultados na Vercel; não constituem, por si só, ensaio funcional autenticado do domínio em produção.

### Gráfico de projeção · Data civil local (#827)

[#827 publicado](https://github.com/welitonsp/quantum-finance/pull/827) no SHA `e3ab444`: a projeção começa no próximo dia do calendário local, mantém o horizonte correto e não inclui lançamentos de amanhã na média dos 30 dias. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48834669100), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48834669066), [prévia Vercel](https://quantum-finance-2vv57tczm-weliton-soares-pinheiros-projects.vercel.app/) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

Às 22h30 de 10/12 em São Paulo, o gráfico antes começava em 12/12 e omitia a recorrência estimada para 11/12. Três regressões falharam antes do ajuste; no HEAD `a05e973`, passaram 21/21 testes em cada um dos fusos America/Sao_Paulo, UTC e America/New_York. HTML, JS e CSS da prévia e da publicação `dpl_3JR8AJqrVFhbU3v12e3qjT1BxMer` retornaram HTTP 200. Fórmulas, classificação, registros e banco preservados.

### Projeção de 30 dias · Falha explícita do cálculo probabilístico (#832)

[#832 publicado](https://github.com/welitonsp/quantum-finance/pull/832) no SHA `2d03be3`: `mcError` separa falha de carregamento, valida percentis e probabilidades, suprime o risco fictício no widget e no Briefing, e preserva a projeção determinística independente. Motor diário rejeita entradas e trajetórias não finitas em vez de estimativa neutra. Sete casos de regressão (motor, hook e Briefing). Sem alteração de banco; [CI e Playwright pré-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48856636104), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48856636095), [Vercel Preview](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/5z8JdKYZ9sgx4YFbAhVZPDGwEmTu), [CI pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48860373167), [Security pós-merge](https://github.com/welitonsp/quantum-finance/actions/runs/48860373136), [Lighthouse informativo](https://github.com/welitonsp/quantum-finance/actions/runs/48860373159) e [produção Vercel READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/9kfp4hYmiq7RmBKMFsDipvoyDRWM) confirmados. C04 e item 12 permanecem abertos.

HEAD homologado `bf7fb13`, integrado após #831 sem conflito de código. O estado READY da Vercel foi verificado; não foi realizado ensaio funcional autenticado em produção. Nenhuma migration aplicada. O contrato de estatísticas ainda usa valores internos de fallback protegidos pelo estado de erro; não são resultados financeiros válidos.

### Simulação mensal · Dimensões válidas (#833)

[#833 publicado](https://github.com/welitonsp/quantum-finance/pull/833) no SHA `9ad5cb9`: valida horizontes inteiros de 1 a 60 meses e de 1 a 1.000 simulações antes de montar as trajetórias. Entradas inválidas retornam erro, sem produzir percentis ou probabilidades fictícias. Fórmulas e cenários válidos preservados. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48865287716), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48865287494), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/C9piFxVtkjSrT3PV8KD8hW1by6Pv) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `149d3e5`, os 43 testes passaram em cada fuso (America/Sao_Paulo e UTC), incluindo 12 entradas inválidas e os dois extremos válidos. No controle com o motor anterior, zero iterações retornava sucesso com probabilidade NaN. A publicação `dpl_3564KnESXzRetZrdkbKM3y2Th2Ch` ficou READY no SHA do merge, com HTTP 200 para HTML, JS e CSS. Sem mudanças no banco. C04 e item 12 seguem abertos.

### Gráfico de projeção · Recorrências pelo histórico (#835)

[#835 publicado](https://github.com/welitonsp/quantum-finance/pull/835) no SHA `5a5a696`: a inferência de recorrências no gráfico usa apenas o histórico até o dia local atual. Lançamentos futuros não criam nem desfazem um padrão histórico. Não altera a média, os compromissos datados, as faturas ou o Monte Carlo. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48877919238), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48877919220), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/443XjhD538DVXycj1zM9cP2RMyr3) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `88496c4`, 23/23 testes passaram em cada fuso (America/Sao_Paulo, UTC e America/New_York); antes, as duas regressões falhavam. Em exemplos fictícios, uma despesa avulsa não vira recorrente por outra com o mesmo nome no futuro, e uma recorrência histórica não desaparece por um lançamento irregular posterior ao horizonte. Publicação `dpl_HUSBf3reXzq5ED1GK9T5MAAsUf1B` READY e HTML/JS/CSS HTTP 200. Sem mudanças em dados ou banco.

### Projeção diária · Risco de saldo zero ou negativo (#837)

[#837 publicado](https://github.com/welitonsp/quantum-finance/pull/837) no SHA `455d998`: gráfico e Briefing esclarecem que o risco diário de 30 dias inclui o saldo chegar a zero ou ficar negativo. A projeção conserva as fórmulas, os limites da métrica e a regra mensal. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48888025763), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48888025979), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/s1B9jcGxkcU4pVdSkCFoUYhxPXYB) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados.

No HEAD `8ab5565`, os testes cobrem o rótulo no Briefing, o aviso do estimador e o comportamento com saldo zero, −R$ 0,01 e +R$ 0,01. Os dois primeiros integram o risco diário; saldo positivo durante toda a trajetória não integra. A publicação `dpl_7SS6sZWsSH5AmRbQoKBBvRrCxhAx` ficou READY com HTML, JS e CSS HTTP 200. Não houve uso de dados reais nem mudança no banco.

### C06 · Data do lançamento no OFX (#839)

[#839 publicado](https://github.com/welitonsp/quantum-finance/pull/839) no SHA `7d32633`: a leitura do OFX recusa o arquivo inteiro se um lançamento importável não tiver data civil válida. O aviso orienta baixar outro extrato; o fluxo não mostra prévia parcial, não grava lançamentos e não ajusta o saldo. O leitor e o Worker preservam a data informada pelo banco em arquivos válidos. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48897314536), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48897314596), [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/tc7Tqa8eruMH2pcvypXsDtPUJRND) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados. C06 permanece aberto.

Quatro regressões reproduzidas com extratos fictícios (data ausente, curta, 30/02 ou precedida por texto). No HEAD `036fb63`, 19/19 testes passaram em America/Sao_Paulo e UTC, cobrindo o leitor e o protocolo do Worker, inclusive ano bissexto, timestamp com fuso e saldo do arquivo válido. CI passou também no teste de interface que verifica o aviso e nenhuma chamada de gravação ou ajuste do saldo. Publicação `dpl_AdLqWfJWD4reqALSzTxSjmzBWtxy` READY, HTML/JS/CSS HTTP 200. Sem dados reais ou mudanças no banco.

### Compras · Chave e QR na entrada assistida de NFC-e (#841)

[#841 publicado](https://github.com/welitonsp/quantum-finance/pull/841) em `5f3ace0`. Em Goiás, o usuário informa a chave ou o link oficial do QR e abre a consulta no portal. Ao receber XML local ou conteúdo colado, o Quantum confere a chave e mostra os produtos sem gravar antes da confirmação. [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48903705637), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48903705322), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/5NpWf6jf1MoectB7X5giQ15ZVTvb) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados. Não é busca automática e não encerra o M-03 nem C06.

HEAD `fb6de8e`: 14/14 testes locais em São Paulo e UTC com fixtures fictícias, cobrindo chave inválida, divergência da nota, link do QR e arquivo XML. Produção `dpl_8fH72YpD6TNFSsFkA6eU2xJYtWQA` READY, HTML/JS/CSS 200; nenhuma nota real foi usada nos testes.

O [portal oficial de Goiás](https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfe/consulta-completa) oferece consulta pública interativa. A documentação do [serviço de protocolo](https://moc.sped.fazenda.pr.gov.br/NFe_NFCe/NFeConsultaProtocolo.html) não prevê itens no retorno, e a [consulta de arquivos XML](https://goias.gov.br/economia/consultas-e-servicos-2/) está na seção de acesso por certificado. Não foi confirmada fonte pública gratuita para buscar produtos da NFC-e de Goiás somente pela chave. Sem cadastro, custo ou envio de chave real a terceiros. Prioridade para a importação automática com revisão explícita quando houver fonte gratuita autorizada; por ora, melhorar o fluxo sem XML.

### Compras · Leitura local do PDF da NFC-e (#843)

[#843 publicado](https://github.com/welitonsp/quantum-finance/pull/843) em `36e2bd069160cb9ef42477b40607c65de49c1e05`. O PDF do Nota Fiscal Goiana com texto selecionável e leiaute reconhecido é lido no aparelho (até 2 MB, 12 páginas e 20 mil células de texto). O Quantum valida a chave e confere a tabela de itens com o total de produtos, separado do total da nota. Valores unitários que não podem ser representados exatamente em centavos exigem revisão. Nada é gravado antes da confirmação. Sem OCR, envio do arquivo, API ou alteração de banco.

22 testes direcionados por fuso (São Paulo e UTC), incluindo leitura real com PDF.js de um PDF sintético de três páginas. Não foi testada uma nota real. Chave e link de QR continuam no fluxo assistido; a busca automática por chave segue pendente de fonte gratuita e autorizada. M-03, C04, C06 e item 12 continuam abertos.

[CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48915320395), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48915320421) e [prévia Vercel](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/2WdnkRegpk5srCfWtno9VhaJcQ1S) aprovados. O [domínio oficial](https://quantum-finance-pi.vercel.app/) respondeu HTTP 200 no HTML, JS e CSS do deploy `dpl_8if8YKJ7xjeZzv5J2mXSvfz5j4qg`.

### Compras · Leitura de QR fiscal por imagem (#845)

[#845 publicado](https://github.com/welitonsp/quantum-finance/pull/845) em `3e89f6670bb6b7bd81ce25886836aedbe36cd811`. O Quantum lê QR em foto ou captura JPG, PNG ou WebP de até 8 MB no aparelho, sem enviar a imagem. Aceita apenas o QR fiscal de Goiás reconhecido pelo validador; a pessoa decide quando abrir a consulta oficial. Não faz download automático dos produtos; PDF, XML e HTML seguem no fluxo de revisão. M-03, C04, C06 e item 12 continuam abertos.

21 testes direcionados por fuso (São Paulo e UTC). Ensaio isolado com QR sintético em Chromium e WebKit com perfil móvel: PNG legível identificado, PNG corrompido recusado e nenhuma requisição externa. Não foi testado em iPhone físico nem com nota real. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48920947575), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48920947602), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/4Xrfwmk1QC9C6P2Z2GKxtHtWmVFt) e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados; deploy `dpl_CDTiXgCNWBsyXkCoUrB3oW4Ne99s` com HTML/JS/CSS HTTP 200.

### Compras · Colagem da página formatada da NFC-e (#847)

[#847 publicado](https://github.com/welitonsp/quantum-finance/pull/847) em `c37c3058fefe8a3f06786239a879b6aa862b73c6`. A página formatada da consulta, quando preserva a tabela no leiaute reconhecido, pode ir direto à revisão. O Quantum exige chave e contagem declarada compatível; orienta a usar a página inteira ou PDF/XML se não puder confirmar os itens. Descontos na nota não são confundidos com itens ausentes. HTML lido em fragmento inerte no aparelho, sem apresentação do conteúdo colado, envio ou registro automático. Não automatiza a busca dos produtos pela chave. M-03, C04, C06 e item 12 permanecem abertos.

30 testes direcionados por fuso (São Paulo e UTC). Ensaios isolados em Chromium e WebKit móvel com documentos fictícios confirmaram aceitação da seleção completa, rejeição da parcial e ausência de execução ou pedidos de subrecursos do HTML. Não houve teste no portal real ou em iPhone físico. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48926784026), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48926783930), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/Cz7jqr8yZhvztiKTj7pDLEczp5ZN) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_Grpoar7qvDtU4tJq8kjiGxEfhTB2` com HTML/JS/CSS HTTP 200.

### Compras · Data civil na importação de NFC-e (#849)

[#849 publicado](https://github.com/welitonsp/quantum-finance/pull/849) em `c65d9c8bc635f0afe62ac1976a4db57ec87536f5`. A importação preserva a data civil de emissão informada no documento. Se não há data de emissão reconhecida, a revisão avisa que usará a data local da confirmação; o instante é capturado uma vez para preços e tributos, mesmo se a gravação atravessar a meia-noite. Sem mudar cálculos de imposto, schema, registros antigos ou fontes externas. M-03, C04, C06 e item 12 permanecem abertos.

No teste de São Paulo, 30/11 às 22h30 retornava 01/12 no fallback UTC. Após a correção, 42 testes direcionados por fuso (São Paulo e UTC) passaram, com adaptadores isolados, sem escrita em banco real. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48932800452), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48932800454), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/42JMVyf9KQKdnuf5hPmCGsJ55MzH) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_4yJMizFWSz47CKSwPHcb8x1ocqwG` com HTML/JS/CSS HTTP 200.

### Compras · Referência de preço na revisão da NFC-e (#851)

[#851 publicado](https://github.com/welitonsp/quantum-finance/pull/851) em `4a5ee9ea8a967506d401735a16583875a06d9f63`. A revisão mostra uma referência de preço anterior entre registros carregados do mesmo nome de produto e de loja, na mesma unidade e em data anterior à emissão. Não altera valor editável, não comprova a última compra e não usa histórico indisponível ou de sessão anterior, nem emissão ou unidade desconhecida. Sem nova consulta externa, gravação automática ou alteração no banco. M-03, C04, C06 e item 12 continuam abertos.

38 testes direcionados por fuso (São Paulo e UTC), com notas fictícias e adaptadores isolados. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48938005621), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48938005791), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/AEAKngxYHwD1fAGz9Qet9TcwHeU7) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_4peFhA4cSiKUmg847ETu2pQXkH1Y` com HTML/JS/CSS HTTP 200.

### Compras · Bloqueio de NFC-e XML com uso denegado (#853)

[#853 publicado](https://github.com/welitonsp/quantum-finance/pull/853) em `23bf2d72dbc2504d677dd898c9f1c17f37ec712e`. O leitor local bloqueia XML `nfeProc` se o protocolo vinculado à mesma chave indicar uso denegado (110 e códigos históricos 301, 302, 303). Protocolo presente com vínculo ou status malformado é recusado; XML sem protocolo segue aceito, sem presunção de autorização. Não consulta a SEFAZ, não verifica autenticidade nem cancelamento posterior e não altera os fluxos PDF, QR e HTML ou o banco. M-03, C04, C06 e item 12 seguem abertos.

33 testes direcionados por fuso (São Paulo e UTC), com XML fictício e gravação simulada; 8 regressões de bloqueio reproduzidas antes da correção. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48946100470), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48946100479), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/3HQTy98UmysE3eTqhSco8Q5qLZmC) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_6AchhVurTiHECSNDe7twjZYQFHpf` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · Uma NFC-e por colagem de HTML (#855)

[#855 publicado](https://github.com/welitonsp/quantum-finance/pull/855) em `14619008a29b9636c5737d580184523910de5877`. Os dois modos de colagem de HTML recusam mais de uma tabela de produtos identificada ou mais de um campo visível de chave reconhecido pelo leiaute antes da revisão. A seleção formatada continua exigindo correspondência com a contagem declarada; o código HTML de uma nota ainda funciona sem a contagem. Sem alteração em PDF, QR, XML, banco ou consulta à SEFAZ. M-03, C04, C06 e item 12 seguem abertos.

36 testes direcionados por fuso (São Paulo e UTC), dados fictícios e gravação simulada; 2 regressões de bloqueio reproduzidas antes do ajuste. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48951555557), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48951555633), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/6abR5hWoEfiPr96FZM3L6JUm5mQB) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_B4mbqXRjFVT9PycrRdFr7SvsF7Vz` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · Preço unitário decimal no XML da NFC-e (#857)

[#857 publicado](https://github.com/welitonsp/quantum-finance/pull/857) em `451400cf16970a2363891b9136ccdb585732ef7b`. A revisão interpreta o ponto decimal do XML e do resultado normalizado do PDF separadamente dos separadores brasileiros do HTML. No XML, `1.230` vira R$ 1,23; `1.234` com quantidade 5 e total da linha R$ 6,17 fica sem preço sugerido até ajuste, sem arredondamento. Para quantidade 1, preserva o fallback do total do item. Não muda preços já gravados, banco ou consulta fiscal. M-03, C04, C06 e item 12 seguem abertos.

40 testes direcionados por fuso (São Paulo e UTC), com preços fictícios e persistência simulada; três regressões de XML reproduzidas antes. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48956929691), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48956929628), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/NTLjopWkgaVH8tab1jiC78bZS35q) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_Gau5bLE2R4sFfD5fFcCqUichf2Kr` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · Reenvio de preços pendentes na mesma revisão (#859)

[#859 publicado](https://github.com/welitonsp/quantum-finance/pull/859) em `f65137264d5a300697682ae3ef3fd9bca314bdd6`. Após falha parcial, a mesma revisão NFC-e mantém marcadas as linhas com gravação confirmada e reenvia só as pendentes selecionadas. Linhas repetidas são independentes, preços pendentes continuam editáveis ao terminar a tentativa, tributos confirmados ou já registrados não são reenviados nessa revisão. Não garante deduplicação em nova importação, recarga ou falha de confirmação de rede; não altera API, histórico nem banco. M-03, C04, C06 e item 12 seguem abertos.

42 testes direcionados por fuso (São Paulo e UTC), com XML fictício e callbacks simulados; dois casos reproduzidos antes. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48962036824), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48962036817), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/4XUTg6fYGkbN1LEcHFWK7rKyVBa7) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_GVjPWzcVe519Kgc2TN9s1nxYRDKE` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · Decimal no preço digitado da NFC-e (#861)

[#861 publicado](https://github.com/welitonsp/quantum-finance/pull/861) em `6efd703401f435496ab3e70bae8de045a29cf6c8`. O campo de preço unitário editado na revisão da NFC-e interpreta `1.23` e `1,23` como R$ 1,23 e preserva o agrupamento explícito `1.234,56`. Entradas ambíguas, mal agrupadas, zero e valores acima do limite seguro de centavos são recusados antes de gravar. Sem arredondamento nem mudança na leitura dos arquivos, histórico, API ou banco. M-03, C04, C06 e item 12 seguem abertos.

50 testes direcionados por fuso (São Paulo e UTC), dados fictícios e callbacks simulados; quatro casos reproduzidos antes. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48967807468), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48967807510), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/6AgA7qkPRfYfE7NY43KU8Kqq7r9g) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_92VhTvJECJ9Av4hL64CHmK3B44EK` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · Chave na linha seguinte do PDF (#863)

[#863 publicado](https://github.com/welitonsp/quantum-finance/pull/863) em `a2b0063a443f0d431f97bc31a62d6cd5dcaffe1c`. O leitor de PDF de NFC-e reconhece os 44 dígitos quando estão logo abaixo do rótulo isolado, próximos e alinhados na mesma página. O fluxo continua conferindo o dígito verificador, o modelo 65, chaves conflitantes e totais. Sem OCR, consulta externa ou alterações de banco. A leitura do QR pela câmera é a próxima melhoria e não implica baixar produtos pelo QR. M-03, C04, C06 e item 12 permanecem abertos.

11 testes direcionados em cada fuso (São Paulo e UTC), com leiaute e dados fictícios, e checagem de tipos. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48972702455), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48972702453), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/7jaj86BdUW4Yxd89KL1xaFWNsv4T) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_C6zgT8eq75yNtBkr3iHiGcoP3LzG` no SHA exato, HTML/JS/CSS HTTP 200.

### Compras · QR fiscal pela câmera (#865)

[#865 publicado](https://github.com/welitonsp/quantum-finance/pull/865) em `6e54bf08f9bdf0a567db19983b13744af14225a1`. O importador lê o QR oficial de NFC-e de Goiás pela câmera do dispositivo após clique e consentimento, sem áudio, sem envio de quadros e sem abrir a consulta automaticamente. Libera a câmera ao ler, fechar, ocultar a página, expirar ou falhar, inclusive se a permissão chega após cancelar. Foto, chave, link e PDF permanecem. Não baixa os produtos nem grava sem revisão; a fonte gratuita e autorizada para itens segue pendente.

56 testes direcionados em São Paulo e UTC e teste de QR fictício em vídeo no Chromium móvel emulado, sem tráfego externo. Sem teste em iPhone físico ou NFC-e real. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48984512701), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48984512770), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/45AmpehUSusc9xxFWyW4JRdvm9bJ) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_E34K5YERtWkQt39wc4gHy9oBzB1c` no SHA exato, HTML/JS/CSS HTTP 200 e câmera permitida apenas à própria origem; microfone e demais bloqueios preservados. M-03, C04, C06 e item 12 seguem abertos.

### Compras · Edição de chave encerra a câmera (#867)

[#867 publicado](https://github.com/welitonsp/quantum-finance/pull/867) em `28cb5bc0c0881da89ca27cab8602a204945bf5d5`. Editar a chave ou o link no importador encerra a leitura pela câmera. Se a autorização da câmera chegar depois, a captura é liberada sem substituir a edição manual. Nada é gravado por esse fluxo; PDF, XML, colagem, foto e validação da nota permanecem.

57 testes direcionados em cada fuso (São Paulo e UTC), com dados fictícios; a regressão falhou antes do ajuste. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48987940752), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48987940757), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/3ryDZms4WBhQ7xkop2HCYFqrxmme) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_A5ywYbMToRWSTuEByc6tP2HYAiEH` no SHA exato, HTML/JS/CSS 200 e política de câmera inalterada. M-03, C04, C06 e item 12 seguem abertos.

### Compras · Nova tentativa dos tributos pendentes (#869)

[#869 publicado](https://github.com/welitonsp/quantum-finance/pull/869) em `e66c4afefe6ec31b6ccc31eeb4002338b71612b7`. Se o registro dos tributos falhar, a revisão permanece aberta. Quando os preços já foram confirmados, a tentativa seguinte registra apenas os tributos pendentes, com o instante da primeira confirmação. Tributos indisponíveis não bloqueiam os preços. Sem mudanças de banco, API ou permissões; não garante deduplicação em nova revisão ou recarga.

60 testes direcionados em cada fuso (São Paulo e UTC) com notas fictícias e callbacks simulados; regressão reproduzida antes da correção. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48993560470), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48993560437), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/7MZwUz8uzSQSbf11J4krEo7mjGHs) e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados. Deploy `dpl_C8CrtVZDqbqx1WEnwsNfsrbA2ZLM` no SHA exato, HTML/JS/CSS HTTP 200. M-03, C04, C06 e item 12 seguem abertos.

### Compras · PDF fiscal sem extensão (#871)

[#871 publicado](https://github.com/welitonsp/quantum-finance/pull/871) em `e89371932cb4b8dbb2f7181a9917eef7c9ba03d7`. Um arquivo sem extensão segue para o leitor somente se vier identificado como `application/pdf` e começar com a assinatura `%PDF-`. Não amplia a aceitação para MIME genérico ou extensão desconhecida. O leitor, a conferência de chave e totais, os limites e a revisão antes de salvar foram preservados. Regressão reproduzida no painel; 64 testes direcionados por fuso (São Paulo e UTC), com arquivos fictícios e leitor simulado para o encaminhamento, sem teste de aparelho físico. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/48999926992), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/48999926989), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados, HTML/JS/CSS HTTP 200. Deploy `dpl_EQFJ4RE9GUCh5HNiKoPidRoxLmbU` no SHA exato. Sem OCR, consulta automática, mudanças de API ou banco. M-03, C04, C06 e item 12 permanecem abertos.

### C04 · Datas inválidas no histórico dos simuladores (#873)

[#873 publicado](https://github.com/welitonsp/quantum-finance/pull/873) em `3042d42e5aeefe3486bd7257dbe456f94ea27679`. Gêmeo Financeiro e Centro de Simulação pausam ao encontrar lançamentos relevantes com data ilegível ou impossível e orientam corrigir em Movimentações. O teste comprovou que a projeção volta depois da correção. Datas civis válidas, exclusão de meses em aberto, datas futuras e movimentações fora do orçamento continuam inalteradas. 90 testes locais em São Paulo no HEAD final; [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49009851057) e [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49009851087) aprovados. Prévia Vercel e [domínio oficial](https://quantum-finance-pi.vercel.app/) confirmados com HTML/JS/CSS HTTP 200; produção `dpl_FYgUDse1wTw3nRVXLB2BmmjNjcXP` no SHA exato. Sem alteração de fórmula ou banco. C04/item 12 seguem abertos.

### C04 · Calendário de despesas anuais no Gêmeo (#874)

[#874 publicado](https://github.com/welitonsp/quantum-finance/pull/874) em `b2384d4a119bd7bf2fe46a0c51842bc4d05e4182`. O Gêmeo exibe, fora da projeção, próximas datas e valores de despesas anuais ativas segundo o calendário de Recorrências. O modo privacidade oculta a lista, cadastros incompletos não recebem datas inventadas e o vencimento cadastrado não comprova pagamento. O teste fictício manteve a mesma requisição ao simulador mesmo quando a despesa anual já aparecia no histórico. Sem mudança de fórmula ou banco. 93 testes locais em São Paulo e 3 regressões direcionadas em UTC e Nova York; [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49015119692) e [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49015119684) aprovados. Prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados com HTML/JS/CSS HTTP 200; produção `dpl_4ZsgWFoGSU6ftw7mZoG1j7s8DbJg` no SHA exato. C04/item 12 permanecem abertos.

### C04 · Datas inválidas em Análises (#875)

[#875 publicado](https://github.com/welitonsp/quantum-finance/pull/875) em `434477d3903de5433ca25205dd992732b9bb63d3`. Análises exclui datas impossíveis ou ilegíveis dos recortes datados do Pareto e avisa que o resultado é parcial. Todo o Histórico mantém os valores sem atribuir uma data e não oferece recomendações diante dessa lacuna. Em Tendências, a série estimada de saldos fica indisponível se uma receita ou despesa relevante não tiver data civil utilizável; o gráfico de despesas mostra os registros datados e avisa sobre exclusões. Sem alteração do parser compartilhado, fórmula ou banco. 9 testes em cada fuso (São Paulo, UTC e Nova York), TypeScript e ESLint passaram. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49021181752), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49021181775), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) verificados; produção `dpl_7aH2qvR8A7t2oonpM8ovSjRgoy1Z` no SHA exato com HTML/JS/CSS HTTP 200. C04 permanece aberto.

### C06 · OFX recusa valor inválido (#876)

[#876 publicado](https://github.com/welitonsp/quantum-finance/pull/876) em `5d34e588d09128b534b970e70e8cfa56e96e2ad6`. A importação OFX recusa o arquivo completo quando faltar valor válido em um lançamento, em vez de descartar a linha e prosseguir com o saldo informado. Leitor direto, Worker e interface foram validados: a interface orienta baixar outro extrato antes de escolher conta, consultar histórico, gravar ou ajustar saldo. Zero explícito continua ignorado; ponto e vírgula decimal válidos preservam sinal e centavos. Sem mudar CSV, PDF, banco ou RPC. 56 testes por fuso (São Paulo, UTC e Nova York), TypeScript e ESLint. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49027530799), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49027530754), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_2EnbndLi79514K7NwcyRKcchLwgZ` no SHA exato com HTML/JS/CSS HTTP 200. C06 permanece aberto.

### C06 · OFX recusa identificador conflitante (#877)

[#877 publicado](https://github.com/welitonsp/quantum-finance/pull/877) em `095e83974fa9b24c6e5f360ce606940063b1a7a3`. O leitor OFX e o Worker recusam o extrato se o mesmo identificador aparecer com data civil ou centavos assinados diferentes. Repetições idênticas seguem contando uma vez. Nenhuma linha ou saldo é oferecido para gravação em caso de conflito; sem mudança na deduplicação entre arquivos, CSV, PDF, banco ou RPC. 62 testes por fuso (São Paulo, UTC e Nova York), TypeScript e ESLint. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49030068639), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49030068618), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_D7otXAAKbJRdedqP5inb12iAWutb` no SHA exato com HTML/JS/CSS HTTP 200. C06 permanece aberto.

### C06 · OFX valida os separadores do saldo (#878)

[#878 publicado](https://github.com/welitonsp/quantum-finance/pull/878) em `7591a0a070e07747388677beafd88f3d70260ca0`. O saldo contábil do extrato OFX valida os separadores de milhar nos formatos brasileiro e internacional sem arredondar ou trocar o sinal. Se inválido, o ajuste não é oferecido e as linhas válidas continuam disponíveis para revisão. Sem alteração no parser de datas ou nos valores de lançamentos, CSV, PDF, banco ou RPC. 88 testes em cada fuso (São Paulo, UTC e Nova York), TypeScript e ESLint. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49033959164), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49033959191), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_HG7Kk9W2F2u915m55s8pjVUbsfc5` no SHA exato e HTML/JS/CSS HTTP 200. C06 permanece aberto.

### C06 · Conflito com histórico OFX da mesma conta (#879)

[#879 publicado](https://github.com/welitonsp/quantum-finance/pull/879) em `2f6a08c454c58656593fc92a80618bb3d50238f0`. Quando um identificador de OFX já encontrado no histórico consultado da mesma conta reaparece com data civil ou valor/direção diferente, a importação pausa antes de gravar ou ajustar saldo e orienta conferir em Movimentações. Repetições idênticas seguem deduplicadas e outras contas e origens ficam fora da comparação. Sem ampliar a consulta ao histórico, alterar banco/RPC, CSV ou PDF. 92 testes por fuso (São Paulo, UTC e Nova York), TypeScript e ESLint. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49036854565), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49036854554), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_C3NhHtd7g8DN59yB3TNah6oENgUH` no SHA exato com HTML/JS/CSS HTTP 200. C06 permanece aberto.

### C06 · Data de referência do saldo OFX (#880)

[#880 publicado](https://github.com/welitonsp/quantum-finance/pull/880) em `65dfa39465f1ca874d9667d28b9b069082c65e7d`. A revisão de OFX não oferece ajuste de saldo quando a sua data precede o primeiro lançamento do arquivo, inclusive na reimportação sem linhas novas. Os lançamentos válidos continuam importáveis. Uma confirmação de ajuste cita a data de referência do extrato, sem tratar o valor como saldo atual. Sem mudança no parser, banco/RPC, CSV ou PDF. 94 testes por fuso (São Paulo, UTC e Nova York), TypeScript e ESLint. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49039919878), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49039919944), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_4ASnuhtenAcvRhkUA9CXkHg8xRpX` no SHA exato com HTML/JS/CSS HTTP 200. C06 permanece aberto.

### C04 · Valores realizados no fluxo semanal (#881)

[#881 publicado](https://github.com/welitonsp/quantum-finance/pull/881) em `6de279511fdc91749df252e55ed617e51c3d82e9`. O Fluxo de Caixa Semanal de Hoje não conta lançamentos com datas futuras como realizados. Datas com horário preservam o dia civil indicado, inclusive no fechamento aos domingos; semanas e agenda usam limites do calendário local. A mudança não move lançamentos futuros para a previsão, não altera a fórmula nem grava dados. 20 testes do motor e do painel por fuso (São Paulo, UTC, Nova York e Tóquio), CI e verificações de tipos/estilo. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49042639745), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49042639768), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_AnZvaXVnmQS6JgkXwuwPy8wudfk9` no SHA exato com HTML/JS/CSS HTTP 200. C04 permanece aberto.

### C04 · Dias úteis no fluxo semanal (#882)

[#882 publicado](https://github.com/welitonsp/quantum-finance/pull/882) em `cd7a1c24510aed584e0a4dfef0bf4d80bbf9bd97`. Agenda e projeção do Fluxo de Caixa Semanal respeitam a opção de antecipar ou postergar vencimentos para dia útil. Usam o calendário de feriados bancários já adotado pelo Gêmeo, preservando o mês e o dia de calendário quando não há regra. Sem mudar fórmula, dados gravados ou confirmação de quitação. 55 testes por fuso (São Paulo, UTC, Nova York e Tóquio), CI e verificações de tipos/estilo. [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49045349769), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49045349765), prévia e [domínio oficial](https://quantum-finance-pi.vercel.app/) aprovados; produção `dpl_4UH6hx6s61MCgfPMqenYjcMp9oUV` no SHA exato com HTML/JS/CSS HTTP 200. C04 permanece aberto.

### Fluxo semanal · recorrência já registrada na competência (#883)

O [#883](https://github.com/welitonsp/quantum-finance/pull/883) foi publicado no SHA `b4d4e1a`. O Fluxo de Caixa Semanal mantém o vencimento na agenda, mas não volta a somar na previsão a ocorrência que já está registrada na mesma competência. A competência seguinte continua elegível. Sem deduplicação da média histórica ou inferência de quitação. 57 testes direcionados por fuso (São Paulo, UTC, Nova York e Tóquio); [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49047287315), [Secret Hygiene](https://github.com/welitonsp/quantum-finance/actions/runs/49047287319), [prévia](https://quantum-finance-4xbm8ipyj-weliton-soares-pinheiros-projects.vercel.app/) e [sistema real](https://quantum-finance-pi.vercel.app/) verificados. C04 continua aberto.

### Análises · destaque do Pareto (#884)

O [#884](https://github.com/welitonsp/quantum-finance/pull/884) está publicado no SHA `6c36dc8`. O Pareto destaca as maiores categorias até atingir pelo menos 80% da despesa do recorte, incluindo a categoria que cruza o corte. O caso de categoria única com 90% deixa de exibir zero categorias. Filtros, valores gravados e Tendências não mudaram. 25 testes por fuso São Paulo, UTC, Nova York e Tóquio, [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49050581195), [Secret Hygiene](https://github.com/welitonsp/quantum-finance/actions/runs/49050581070), [prévia](https://quantum-finance-mbyyjjpx5-weliton-soares-pinheiros-projects.vercel.app/) e [sistema real](https://quantum-finance-pi.vercel.app/). C04 permanece aberto.

### Análises · consumo e aplicações (#885)

O [#885](https://github.com/welitonsp/quantum-finance/pull/885) está publicado no SHA `3065719`. Os dois gráficos de Pareto adotam a classificação do orçamento: aportes e aplicações reconhecidos não contam como despesas de consumo nem como sugestão de corte. A série de saldos preserva seus lançamentos e critérios. 28 testes por fuso São Paulo, UTC, Nova York e Tóquio; [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49052710573), [Secret Hygiene](https://github.com/welitonsp/quantum-finance/actions/runs/49052710562), [prévia](https://quantum-finance-ayrbt8arb-weliton-soares-pinheiros-projects.vercel.app/) e [sistema real](https://quantum-finance-pi.vercel.app/). C04 permanece aberto.

### Análises · saldo confirmado em Tendências (#886)

O [#886](https://github.com/welitonsp/quantum-finance/pull/886) está publicado no SHA `a931015`. Em Análises, a evolução estimada dos saldos no Supabase espera pelo saldo atual confirmado. Saldo de abertura ou dado antigo não substituem a confirmação, R$ 0 é aceito quando confirmado, e o Pareto não é ocultado por esse motivo. A fórmula e o fluxo legado não foram alterados. 58 testes direcionados após o ajuste; [CI e Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49055669755), [Secret Hygiene](https://github.com/welitonsp/quantum-finance/actions/runs/49055669747), [prévia](https://quantum-finance-qcqy69m16-weliton-soares-pinheiros-projects.vercel.app/) e [sistema real](https://quantum-finance-pi.vercel.app/) verificados. C04 continua aberto.

**Contas · faturas e dívidas confirmadas.** O [#887](https://github.com/welitonsp/quantum-finance/pull/887) foi publicado no SHA `f7a87a6`. O patrimônio, os passivos e o detalhamento pausam quando faltam faturas ou dívidas; ativos confirmados continuam visíveis. Com cartão cadastrado, a fatura espera histórico completo e sem filtros. Uma lista de cartões confirmada como vazia não depende do histórico; zero confirmado continua válido. C04 segue aberto, sem mudanças no banco ou nas fórmulas. Foram 32 testes por fuso; [CI/Playwright](https://github.com/welitonsp/quantum-finance/actions/runs/49058183919), [Security](https://github.com/welitonsp/quantum-finance/actions/runs/49058183893), [integração com Supabase local](https://github.com/welitonsp/quantum-finance/actions/runs/49058183913), [prévia](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/C6Mi4H3aX88mqSXmQWBFyWGWPnY8) e [produção](https://quantum-finance-pi.vercel.app/) confirmados.

## Atualização após a primeira homologação

- [#689](https://github.com/welitonsp/quantum-finance/pull/689) integrado em `fdd8f83`. [Deployment READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/2FUHmh8XCjV9CGm7SCfGQY9naXkS).
- [#690](https://github.com/welitonsp/quantum-finance/pull/690) integrado em `995130d`. O painel sinaliza entradas e saídas mensais parciais e oculta valores indisponíveis. [Deployment READY](https://vercel.com/weliton-soares-pinheiros-projects/quantum-finance/AL7YzDnj7PMxnxzCWQRuqgBjukcT).
- [#692](https://github.com/welitonsp/quantum-finance/pull/692), [#693](https://github.com/welitonsp/quantum-finance/pull/693) e [#694](https://github.com/welitonsp/quantum-finance/pull/694) foram incorporados ao #671; o conjunto foi homologado e integrado à `main` em `3f6ae20`.
- [#669](https://github.com/welitonsp/quantum-finance/pull/669) foi integrado em `7d0ffd3` e publicado. A configuração Vercel consultada contém variáveis Firebase e não contém o seletor/configuração pública Supabase; por isso o fluxo novo não está ativo no domínio oficial.
- [#685](https://github.com/welitonsp/quantum-finance/pull/685) foi reconstruído sem o empilhamento antigo, reduzido a três arquivos e integrado em `96720f6`. O adaptador não foi conectado à Home.
- Em leitura dos catálogos do Supabase, foram observadas as assinaturas de `cash_position`, `create_transfer`, `execute_agent_action`, `delete_my_account` e `delete_my_transactions`. O gatilho e a função específicos de transferência do baseline não apareceram sob os nomes esperados. As constraints de tamanho para os nomes de conta/cartão e a pergunta de IA correspondem ao Git. O índice redundante não apareceu e não foram observados grants de mutação na linha do tempo para o papel autenticado. A equivalência semântica dos demais objetos segue em análise.
- Os trechos recuperados do histórico confirmam que 387 era uma contagem preliminar. O ledger individual dos achados segue pendente.
