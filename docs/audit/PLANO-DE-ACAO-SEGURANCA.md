# Plano de ação de segurança e controles

Guia para quem for executar as melhorias da auditoria de 25/12/2026. O que ainda falta está só em [Pendências](../PENDENCIAS.md); este arquivo explica **o que fazer e como conferir**, sem repetir o andamento.

**Este repositório é público.** O plano mostra objetivos e critérios, não os detalhes da auditoria. Alguns itens são reforços ou verificações, e não falhas comprovadas. Quem for corrigir deve pedir o relatório completo ao dono do projeto. Não publique detalhes em issue, PR, commit ou comentário, nem relate uma falha por esses canais: fale com o dono em particular.

## Regras para executar

1. Um assunto por PR, com dados fictícios e custo zero.
2. Mudança no banco de produção, em permissões, segredos ou login exige autorização do dono para aquele caso.
3. Ter uma cópia dos dados antes de qualquer mudança no banco.
4. Descrever no PR o que passa a funcionar, sem explicar como explorar o estado anterior.
5. Um item só termina com novo teste e conferência em produção. PR mesclado não basta.

## Ordem

| Onda | Itens | Motivo |
|---|---|---|
| 1 | PS01, PS02, PS08 | Proteger os dados e a privacidade primeiro |
| 2 | PS03, PS04, PS05, PS09 | Reforçar acesso e mudanças |
| 3 | PS06, PS07, PS10, PS11, PS12 | Completar operação e manutenção |

## Itens

As referências são objetivos do COBIT 2019, usados como boa prática. O dono valida prioridade, responsável e prazo.

| Item | Prioridade | O que fazer | Como conferir que ficou pronto | Quem | Referência |
|---|---|---|---|---|---|
| **PS01 Continuidade** | Alta | Manter cópia cifrada fora do banco e provar a restauração ([roteiro](../QUANTUM-BACKUP-RECOVERY.md)). | A rotina roda no horário; uma cópia é restaurada em ambiente descartável com contagens e somas iguais; data e duração ficam registradas. | Dono e desenvolvimento | DSS04 |
| **PS02 Privacidade na IA** | Alta | Enviar o mínimo necessário e manter o consentimento fiel ao tratamento e aos provedores. | Testes com textos fictícios variados mostram o que sai do app; a tela informa todos os provedores possíveis; recusar o consentimento impede o envio. | Dono e desenvolvimento | APO10, APO14 |
| **PS03 Sessões** | Média | Reforçar o ciclo de vida das sessões e o controle de aparelhos pela pessoa. | Teste de saída, expiração, troca de conta e encerramento em outros aparelhos, conferido no servidor. | Desenvolvimento | DSS05 |
| **PS04 Mudanças** | Média | Reforçar os testes exigidos antes da publicação e registrar revisão separada em banco, login, dinheiro e IA. | Um PR de teste com falha não pode ser mesclado; um PR sem relação com o teste não fica travado. | Dono e desenvolvimento | BAI06, BAI07 |
| **PS05 Menor privilégio** | Média | Garantir que todo objeto novo do banco nasça fechado e só receba a permissão necessária. | O CI cria objetos de teste e reprova acesso indevido; os testes de RLS continuam verdes. | Desenvolvimento | DSS05 |
| **PS06 Monitoramento** | Média | Melhorar a regularidade das verificações e avisar quando uma delas não rodar. | Sete dias com a frequência combinada; uma falha simulada gera aviso e depois se encerra. | Desenvolvimento | DSS01 |
| **PS07 Conciliação** | Média | Conferir cada conta com o extrato todo mês e avisar quando faltar. | Cada conta ativa tem conferência do mês; diferença aparece com valor e motivo. | Dono e desenvolvimento | DSS06 |
| **PS08 Interfaces em uso** | Baixa | Conferir que o banco publicado só tem as interfaces que o código atual usa. | O catálogo da produção e o das migrações são iguais; os fluxos atuais continuam funcionando. | Dono e desenvolvimento | DSS05 |
| **PS09 Dependências** | Baixa | Atualizar bibliotecas, fixar versões e cobrir todas as partes em uso nas verificações automáticas. | A auditoria de dependências roda em todas as partes; os registros do CI não mostram conteúdo sensível. | Desenvolvimento | DSS05, BAI10 |
| **PS10 Limites** | Baixa | Uniformizar limites de tamanho, lote e tempo em importações e funções. | Entradas fictícias acima do limite são recusadas cedo, com mensagem clara, e as normais continuam aceitas. | Desenvolvimento | DSS05 |
| **PS11 Documentos** | Baixa | Atualizar documentos de segurança, acessos, dados, riscos e incidentes para Supabase e Vercel. | Os documentos batem com o ambiente atual; uma simulação curta de incidente foi registrada. | Desenvolvimento e dono | BAI10, DSS02 |
| **PS12 Ciclo de vida dos arquivos** | Baixa | Tratar os arquivos da pessoa junto com os demais dados na exportação e na exclusão. | Com uma conta fictícia, o destino de cada arquivo é conferido depois da exclusão. | Desenvolvimento | APO14 |

## Ao concluir um item

1. Rodar os testes da área e a verificação completa do CI.
2. Conferir a versão publicada, só com leitura, sem copiar dados reais para o PR.
3. Pedir ao dono para confirmar o fechamento no relatório completo.
4. Retirar o item de [Pendências](../PENDENCIAS.md) e registrar a entrega no [histórico](../HISTORICO-PENDENCIAS.md), no mesmo PR.

A auditoria foi uma autoavaliação com apoio de IA, não uma certificação nem uma avaliação independente.
