# Runbook de operação — Vercel + Supabase

[Checklist](PENDENCIAS.md) · [Resposta a incidentes](INCIDENT_RESPONSE.md) · [Portabilidade e recuperação](PORTABILIDADE-E-RECUPERACAO.md) · [Catálogo hospedado (DB01)](audit/DB01-CATALOGO-2026-12-15.md)

Estado em 15/12/2026. Produção: frontend na Vercel (build com `VITE_AUTH_PROVIDER=supabase`, `.env.production`) e banco, autenticação, RLS, RPCs, função de borda `quantum-ai` e `pg_cron` no projeto Supabase `quantum-finance` (sa-east-1, PostgreSQL 17). O Firebase **não é inicializado** no build de produção; o código dele continua no repositório (seção 5).

## 1. O que muda o quê

| Mudança | Como chega à produção | Automático? |
|---|---|---|
| Frontend (`src/`) | Merge na `main` → deploy de produção da Vercel; cada PR ganha uma prévia | Sim |
| Migration (`supabase/migrations/`) | Aplicada manualmente no projeto hospedado (conector/CLI) | **Não** — merge não aplica SQL |
| Função de borda (`supabase/functions/quantum-ai`) | Implantação manual da função | **Não** |
| Segredos (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `ENABLE_PRODUCT_AI`, `ALLOWED_ORIGINS`) | Painel/CLI do Supabase, só na função. `ALLOWED_ORIGINS` (opcional, vírgulas, só https) libera domínios extras no CORS além do oficial, prévias da Vercel e localhost | Não |
| Agendamento | `cron.job` `qf-recorrentes-diario` (`0 4 * * *`) criado pela migration 24 | — |

Consequência: código de frontend que dependa de um objeto de banco novo só pode ir para a `main` **depois** que a migration estiver aplicada, ou precisa tolerar a ausência dele (como a exportação faz com `recurring_execution_links`, migration 91 ainda não aplicada).

## 2. Antes de aplicar uma migration no hospedado

1. Rodar a assinatura do catálogo (`supabase/tests/assinatura_catalogo_publico.sql`) no hospedado e num banco local montado pelas migrations **até a anterior**; as saídas devem ser iguais (DB01: 921 objetos, zero divergências sem a 91).
2. Ensaiar o upgrade a partir do estado anterior com dados fictícios (modelo: `supabase/tests/ensaio_rc01_upgrade_recorrencias.sh`).
3. Ter autorização explícita do owner. Não reaplicar SQL pelo número de versão: o histórico hospedado tem nomes/versões diferentes do repositório só no registro.
4. Depois de aplicar, repetir a assinatura: a única diferença deve ser o que a migration criou.

## 3. Reversão do frontend

Instrumento: na Vercel, promover um deploy anterior de produção (Instant Rollback / *Promote to Production*). Não exige build novo.

**Só é seguro se o frontend antigo for compatível com o banco atual.** Regras:

- Migrations deste projeto são aditivas (sem `DROP` nos objetos usados pelo app). Um frontend antigo continua encontrando tabelas, colunas e RPCs que usava.
- Verificar se o deploy de destino chama RPC ou grava coluna que **deixou de aceitar** o formato antigo (ex.: restrições novas). Conferir as migrations aplicadas depois do commit de destino.
- Reverter **frontend** não desfaz migration nem função de borda. Para desfazer banco, ver seção 4 — nunca "desfazer" SQL à mão em produção sem ensaio.

Verificação de 15/12: o frontend da `main` (`6df9a65`) não chama `execute_recurring_occurrence` e só lê `recurring_execution_links` na exportação, tolerando a ausência (coleção indisponível). Portanto ele roda contra o banco hospedado atual, que não tem a 91. Qualquer deploy anterior a ele também — nenhuma migration aplicada depois removeu objetos.

Execução real da reversão: **não demonstrada** (exige operar a produção; pendente de autorização). Roteiro para a primeira vez: escolher um horário sem uso, promover o deploy anterior, abrir Hoje/Contas/Movimentações com uma conta de teste, promover de volta o atual, registrar os dois IDs de deploy no checklist.

## 4. Restauração de dados

- **Ensaio sintético (feito):** `pg_dump -Fc` + `pg_restore` em banco local preservam lançamentos, vínculos, restrições e políticas (`supabase/tests/ensaio_rc01_upgrade_recorrencias.sh`, passo 4; `recurring_trace_concurrency_backup.sh` e `backup_transferencia_logico.sh` no CI).
- **Hospedado (não verificado):** confirmar no painel do Supabase qual backup o plano atual oferece (frequência, retenção, se há recuperação a um ponto no tempo) antes de depender dele. Não presumir.
- O JSON de portabilidade do app **não** é backup restaurável (ver [Portabilidade e recuperação](PORTABILIDADE-E-RECUPERACAO.md)).
- Restauração no hospedado só com autorização, em projeto/branch separado primeiro, comparando a assinatura do catálogo e contagens por tabela.

## 5. Dependências do Firebase (legado) — mapa antes de desativar

Não desligar nenhum serviço Firebase antes de resolver cada linha:

| Dependência | Onde | Impacto de desligar hoje |
|---|---|---|
| E2E principal (Playwright) | `playwright.config.ts` sobe o app com `VITE_USE_EMULATOR=true`; `ci.yml` instala `firebase-tools@15.23.0` e sobe os emuladores | O CI perde o E2E. **Esses testes exercitam o caminho Firebase, não o de produção.** Só `supabase-mfa-local.yml` e `supabase-manual-cash.yml` rodam navegador contra Supabase local |
| Testes de Rules | `npm run test:rules` (emulador Firestore) | Cobrem `firestore.rules`, que não protege a produção atual |
| Código do app | 43 arquivos em `src/` importam Firebase (hooks `*Firebase`, `shared/api/firebase`) | Escolhidos no build por `VITE_AUTH_PROVIDER`/`DATA_BACKEND`; remover exige migrar os testes que os usam |
| Cloud Functions | `functions/` (12 callables + 2 agendadas) | Sem uso pelo build de produção; testes próprios (`npm --prefix functions test`) |
| `.env.example` | `VITE_AUTH_PROVIDER=firebase` | Desenvolvimento local cai no Firebase por padrão |

Ordem sugerida (cada passo é um PR com decisão própria): 1) E2E principal contra Supabase local; 2) `.env.example` para Supabase; 3) remover testes de Rules e emuladores do CI; 4) remover `functions/` e hooks `*Firebase`; 5) desligar o projeto Firebase.

## 6. Incidentes

Playbooks atualizados para Supabase em [INCIDENT_RESPONSE.md](INCIDENT_RESPONSE.md) §3.
