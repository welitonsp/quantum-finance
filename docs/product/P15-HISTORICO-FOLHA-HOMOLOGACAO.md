# Remuneração: homologação do histórico de folhas

**Escopo:** salvar o contracheque mensal regular após confirmação da competência e fonte pagadora, consultar as últimas 12 versões e incluir os registros na cópia de portabilidade. A ficha anual continua sendo uma fonte de conferência, sem criar pagamentos. Rubricas novas entram como linhas; código repetido não identifica contrato. O PDF e os arquivos de teste pessoais não são enviados nem guardados. A gravação não cria lançamentos, não muda saldos e não marca dívidas como pagas.

## Verificações para liberar

- No CI e no banco descartável, aplicar esta migration por último, usar usuários e folha fictícios, confirmar AAL2, titular, soma exata de rubricas, gravação atômica, reenvio idempotente e recusa de retificação sem comparação explícita. Uma rubrica nova ou repetida deve ser preservada. Teste SQL: `supabase/tests/rls_payroll_monthly_history.sql`.
- No navegador com banco de teste e `VITE_ENABLE_PAYROLL_SAVE=true`, importar um PDF sintético, confirmar a origem, salvar e recarregar. O histórico deve manter uma só versão após um reenvio equivalente. Conferir AAL1, outra sessão e erro de gravação.
- Conferir portabilidade com as três coleções, sem assinatura interna, sem dados de outros titulares e sem cópia parcial. A interface deve interromper a exclusão se a cópia destas coleções estiver indisponível. Conferir que a RPC de exclusão remove somente a conta de teste e suas folhas.
- **Não ativar a variável nem aplicar a migration hospedada só porque o PR foi mesclado.** Antes de uma janela de ativação, confirmar aprovação específica, backup restaurável, verificação de acesso e um teste controlado. Manter o botão desativado por padrão.

## Reversão

Desativar `VITE_ENABLE_PAYROLL_SAVE` e publicar a configuração aprovada; isso esconde novas gravações e a consulta no painel, mas não apaga registros e não retira a portabilidade quando o banco já estiver provisionado. Se houver necessidade de suspender escrita na base, não remover as tabelas: restringir apenas a função de gravação em janela controlada e preservar a leitura e a exportação. Nenhuma reversão automática remove dados.

- Ensaio descartável de troca de sessão: se o titular confirmado na prévia for diferente do titular da requisição, a gravação deve falhar antes de criar fonte, folha ou rubrica. A mesma regra vale se a identificação esperada estiver ausente.

- Compatibilidade da portabilidade: antes de liberar, comprovar que a RPC com argumento de titular está ativa, inclusive após desligar o botão de gravação. Não interpretar ausência da RPC como ausência de folhas já salvas; o limite de volume ainda precisa de um caminho de cópia integral antes da ativação.

## P15 — Histórico da folha: critérios para homologação

Estado: protótipo local. Não marca P15 como publicado ou integrado ao caixa.

- A gravação persiste dados estruturados mensais, não o PDF; deduções já em folha não baixam saldo. Pagamento líquido deve ser conciliado com a movimentação do OFX, sem nova receita automática.
- Guardar sob titular e MFA. Validar permissões no Postgres isolado e pela API autenticada, inclusive sessão trocada, ausência de MFA e conta sem folha.
- A versão da cópia é privada à operação e nunca integra o arquivo. Cópia incompleta, RPC ausente ou versão ausente/inválida não autorizam exclusão. Se nova folha entrar após a cópia, pedir nova confirmação e não repetir sozinho. O caminho anterior de excluir deve continuar protegendo obrigações de grupo e só ser aceito se o banco verificar ausência de histórico.
- Antes de expor “Salvar folha”, validar em ambiente descartável a versão antiga do cliente com o novo banco e a nova versão com o novo banco. Ordem para futura implantação separadamente autorizada: banco/guard primeiro, conferir contratos disponíveis no PostgREST, app com o botão e o gate de servidor desligados, homologar cópia e exclusão fictícias, só então habilitar em janela separada. O gate nasce desativado e nega escrita mesmo com JWT AAL2 válido; desligar apenas o botão não atende esse requisito. Desligar gravação nunca remove a proteção de cópia nem a porta de exportação. Não interromper exclusão da versão atual por publicar cliente dependente de banco ainda não compatível.
- A cópia lê páginas de até 500 com cursor por chave e versão, compara o número exato de linhas e reconfere o manifesto antes de aceitar as três coleções. Uma falha descarta o conjunto da folha, sem liberar exclusão. Com dados fictícios, os testes separados do Postgres embutido e do cliente cobriram 16.001 rubricas sem truncar.
- Aplicação futura: conferir a ordem com a lista de migrations/dry-run, as assinaturas com `to_regprocedure` e os endpoints REST após o cache atualizar. Não usar inclusão genérica de migrations retrodatadas; a fundação inédita fica depois das migrations conhecidas e antes do guard.
- A rotação da versão cobre as gravações feitas pela RPC. Não fazer alterações administrativas diretas nas tabelas de folha sem invalidar a versão; qualquer futura ferramenta de manutenção precisa seguir esse contrato.
- O PostgreSQL nativo local validou duas conexões nos dois sentidos da corrida. PostgREST local com JWT sintético validou permissões, cópia e exclusão (não testa login/MFA real do GoTrue). Ainda faltam o pipeline oficial, Supabase descartável, prévia e navegador antes de decidir a publicação.
