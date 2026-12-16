# Implantação em produção — 15/12/2026

Autorização do owner: "Sim para todos" (aplicar 91, D1 e D6 no banco hospedado e implantar a função `quantum-ai`).
Projeto Supabase `axvsknfbyfhrmkwvbbcn` (sa-east-1). Executado em sequência, uma etapa por vez, com conferência antes e depois.

## Linha de base (antes)

- Catálogo do esquema público: 921 objetos, assinatura `4b9e10b24ad0c159a41df22a6cdd41c7`, igual ao repositório **sem** a 91 ([DB01](DB01-CATALOGO-2026-12-15.md)).
- Dados agregados: 787 lançamentos, soma ativa 57.877.745 centavos, 828 linhas de histórico, 0 recorrências, 1 conta, 0 grupos, 1 usuário.
- Função `quantum-ai` versão 6 (7/12/2026), igual à `main` anterior ao #920; `verify_jwt` ligado.

## Etapas

| # | O quê | Origem | Conferência depois |
|---|---|---|---|
| 1 | Migration 91 `recurring_execution_trace` | `main` (`20261209000091_recurring_execution_trace.sql`, sem `begin`/`commit`, que a ferramenta já envolve em transação) | Catálogo = `main` objeto por objeto (959 objetos). Dados iguais à linha de base. Nenhum vínculo criado (sem backfill). Agendamento `qf-recorrentes-diario` ativo. |
| 2 | D6 `transferencia_chave_divergente` | PR [#974](https://github.com/welitonsp/quantum-finance/pull/974) | `create_transfer` com a mesma impressão digital do banco de ensaio. Só `authenticated` executa, `anon` não. Dados iguais. |
| 3 | D1 `excluir_conta_grupos` | PR [#975](https://github.com/welitonsp/quantum-finance/pull/975) | Catálogo inteiro idêntico ao banco de ensaio `main + D6 + D1`, onde os 28 testes SQL passaram: assinatura `30954ac97d4ebc1cf2ac90f9e5303f6e`, 959 objetos. Dados iguais. |
| 4 | Função `quantum-ai` versão 7 | `main` + PR [#966](https://github.com/welitonsp/quantum-finance/pull/966) (`gateError.ts`). Quatro arquivos, sem `index_test.ts`. | 9/9 testes Deno antes de publicar. Os arquivos publicados conferem com os testados. `verify_jwt` continua ligado. |

O verificador de segurança do Supabase não aponta nada de nível erro. Os avisos são os já conhecidos: funções `SECURITY DEFINER` chamadas de propósito por usuário logado, cada uma conferindo login e MFA, incluindo as duas novas da 91. A proteção contra senha vazada continua desligada como antes; é configuração do Auth, fora deste lote.

## O que a produção tinha e a `main` ainda não (resolvido na mesma noite)

> Atualização: #975 e #974 foram integrados em 15/12 à noite; banco e `main` coincidem. O texto abaixo descreve a janela entre a implantação e o merge.

- **D6 e D1 estão no banco antes do merge** dos PRs #974 e #975. Até o merge, a `main` não descreve o banco por inteiro. Merge recomendado na ordem #962 → #975 e #974.
- **D1 no app:** até o #975 (e o #962, base dele) chegar à Vercel, o app atual mostra um erro genérico quando a exclusão é bloqueada por valor em aberto (QF409). O dinheiro dos outros membros já está protegido. Hoje não há grupos, então ninguém é afetado.
- **Função de IA:** a versão 7 também leva a classificação de produtos do #920, já na `main`. Ela fica desligada enquanto o secret `ENABLE_PRODUCT_AI` não for `true` e, assim, não consome cota nem chama o provedor.
- **Não houve chamada real da função depois da publicação.** A rede deste ambiente não alcança o domínio do Supabase. A confirmação fica para o primeiro uso no app: abrir a IA e mandar uma pergunta.

## Como desfazer

- **Função:** publicar de novo os arquivos de `supabase/functions/quantum-ai` do commit anterior ao #920 (versão 6), com `verify_jwt` ligado.
- **D1 / D6:** recriar `delete_my_account` / `create_transfer` com a definição da `main` (última migration que as define antes de 15/12), mantendo `revoke` de `public, anon` e `grant` para `authenticated`. Só substitui a função; não mexe em dados.
- **91:** como não há vínculos gravados, o retorno é remover `recurring_execution_links` e `execute_recurring_occurrence`, recriar `mark_recurring_executed` e `run_due_recurring_tasks` na versão anterior e retirar as duas restrições `*_id_user_trace_key`. Depois que o agendador gravar vínculos, desfazer apaga a origem registrada. Nesse caso, prefira corrigir para frente.
