# Remuneração: homologação do histórico de folhas

**Escopo:** salvar o contracheque mensal regular após confirmação da competência e fonte pagadora, consultar as últimas 12 versões e incluir os registros na cópia de portabilidade. A ficha anual continua sendo uma fonte de conferência, sem criar pagamentos. Rubricas novas entram como linhas; código repetido não identifica contrato. O PDF e os arquivos de teste pessoais não são enviados nem guardados. A gravação não cria lançamentos, não muda saldos e não marca dívidas como pagas.

## Verificações para liberar

- No CI e no banco descartável, aplicar esta migration por último, usar usuários e folha fictícios, confirmar AAL2, titular, soma exata de rubricas, gravação atômica, reenvio idempotente e recusa de retificação sem comparação explícita. Uma rubrica nova ou repetida deve ser preservada. Teste SQL: `supabase/tests/rls_payroll_monthly_history.sql`.
- No navegador com banco de teste e `VITE_ENABLE_PAYROLL_SAVE=true`, importar um PDF sintético, confirmar a origem, salvar e recarregar. O histórico deve manter uma só versão após um reenvio equivalente. Conferir AAL1, outra sessão e erro de gravação.
- Conferir portabilidade com as três coleções, sem assinatura interna, sem dados de outros titulares e sem cópia parcial. A interface deve interromper a exclusão se a cópia destas coleções estiver indisponível. Conferir que a RPC de exclusão remove somente a conta de teste e suas folhas.
- **Não ativar a variável nem aplicar a migration hospedada só porque o PR foi mesclado.** Antes de uma janela de ativação, confirmar aprovação específica, backup restaurável, verificação de acesso e um teste controlado. Manter o botão desativado por padrão.

## Reversão

Desativar `VITE_ENABLE_PAYROLL_SAVE` e publicar a configuração aprovada; isso esconde novas gravações e a consulta no painel, mas não apaga registros e não retira a portabilidade quando o banco já estiver provisionado. Se houver necessidade de suspender escrita na base, não remover as tabelas: restringir apenas a função de gravação em janela controlada e preservar a leitura e a exportação. Nenhuma reversão automática remove dados.
