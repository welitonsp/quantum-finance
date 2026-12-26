# RIPD — Relatório de Impacto à Proteção de Dados Pessoais (FASE I)

> Relatório de Impacto à Proteção de Dados (LGPD art. 38) do Quantum Finance.
> Consolida o tratamento de dados pessoais e financeiros, riscos e salvaguardas.
> Complementa: [`DATA_INVENTORY.md`](./DATA_INVENTORY.md),
> [`ACCESS_MATRIX.md`](./ACCESS_MATRIX.md),
> [`ADR_005_RETENTION_POLICY.md`](./ADR_005_RETENTION_POLICY.md),
> [`SECURITY.md`](./SECURITY.md) e [`INCIDENT_RESPONSE.md`](./INCIDENT_RESPONSE.md).
>
> Versão: 2026-12-23. Desde 21/11/2026 os dados ficam no Supabase e o app na Vercel. As tabelas abaixo que citam Firebase descrevem a versão anterior; a equivalência está na seção 8.
> Versão original: 2026-06-19. Revisar a cada marco que altere coleta, finalidade ou retenção.

---

## 1. Identificação

| Item | Descrição |
|---|---|
| Controlador | Titular operador do Quantum Finance (uso pessoal/individual) |
| Aplicação | Quantum Finance — gestão financeira pessoal |
| Base legal predominante | Consentimento do titular (art. 7º, I) e legítimo interesse para segurança |
| Encarregado (DPO) | A designar pelo controlador antes de operação multiusuário |

---

## 2. Dados pessoais tratados

| Categoria | Exemplos | Sensibilidade |
|---|---|---|
| Identificação | e-mail (auth), UID Firebase | Média |
| Financeiros | transações, saldos, faturas, dívidas, metas, orçamentos (`value_cents`) | **Alta (P0)** |
| Documentos importados | extratos CSV/OFX/PDF, comprovantes | **Alta (P0)** |
| Comportamentais | categorização, recorrências, decisões do agente (`/decisions`) | Média |
| Técnicos | inscrição de aviso do aparelho (`push_tokens`, só com permissão; o aviso é cifrado e leva só quantidades de contas), tokens FCM (legado), logs sanitizados, App Check | Baixa |

Inventário completo e localização: [`DATA_INVENTORY.md`](./DATA_INVENTORY.md). Todos os
dados pessoais residem sob `users/{uid}/...` no Firestore.

---

## 3. Finalidades e minimização

- **Finalidade única:** prover ao próprio titular controle financeiro, análises e
  recomendações. Não há compartilhamento com terceiros nem publicidade.
- **Minimização:** persiste-se apenas o dado normalizado necessário. Conteúdo bruto de
  documentos é processado preferencialmente em memória; não se loga conteúdo bruto.
- **IA:** PII é mascarada (`maskPII`) antes de qualquer envio ao modelo. No chat e nos relatórios,
  da descrição só saem palavras conhecidas de comércio e contas; na categorização, nomes de pessoas
  são ocultados e saúde, religião e família viram rótulo geral (`personalText.ts`); a chave Gemini
  reside apenas no backend (Secret Manager). Ver [`AI_AGENT_GUARDRAILS.md`](./AI_AGENT_GUARDRAILS.md).

---

## 4. Fluxo e salvaguardas técnicas

| Salvaguarda | Estado |
|---|---|
| Isolamento por usuário (`users/{uid}`) | ✅ Firestore Rules |
| Validação de schema na borda | ✅ Rules versionadas + Zod `.strict()` |
| Trilha de auditoria imutável (Modelo A) | ✅ `history` append-only pareado por batch |
| Logs sanitizados (sem PII/valores/segredos) | ✅ `consoleLoggingPolicy.test.ts` |
| App Check + replay protection | ✅ 5 callables (`enforceAppCheck` + `consumeAppCheckToken`) |
| Criptografia em trânsito/repouso | ✅ Firebase (TLS + criptografia gerenciada) |
| Diário de decisões de IA auditável | ✅ contrato `/decisions` (FASE H) |

---

## 5. Direitos do titular (LGPD art. 18)

| Direito | Implementação |
|---|---|
| Acesso / portabilidade | `DataPrivacyService.exportAllUserData()` (export completo) |
| Eliminação | `deleteUserAccount()` → `recursiveDelete(users/{uid})` + `auth().deleteUser` (Admin SDK) |
| Revogação de consentimento | coleção `consents/` + `DataPrivacyPanel` |
| Informação sobre tratamento | este RIPD + [`DATA_INVENTORY.md`](./DATA_INVENTORY.md) |

Retenção e descarte: [`ADR_005_RETENTION_POLICY.md`](./ADR_005_RETENTION_POLICY.md).

---

## 6. Matriz de risco residual

| Risco | Probab. | Impacto | Mitigação | Residual |
|---|---|---|---|---|
| Vazamento de PII em logs | Baixa | Alto | Política de logs + teste estático | **Baixo** |
| Acesso cruzado entre usuários | Muito baixa | Alto | Rules `isOwner` + testes emulator | **Baixo** |
| Exposição da chave de IA | Muito baixa | Alto | Secret Manager (server-only) | **Baixo** |
| LLM expõe/alucina dado financeiro | Baixa | Médio | `maskPII` + contrato de resposta (sem número literal) | **Baixo** |
| NFC-e / SSRF (não implementado) | — | Alto | **Bloqueado** até gate SSRF completo | N/A |
| Migração float→cents legada | Baixa | Médio | Migração automática **bloqueada**; diagnóstico read-only | **Baixo** |

---

## 7. Recomendações antes de uso por outras pessoas

- Indicar formalmente o encarregado de dados.
- Publicar política de privacidade e termos de uso.
- Manter a busca automática de notas fiscais bloqueada até haver validação completa de endereço.

O acompanhamento está em [Pendências](PENDENCIAS.md).

## 8. Ambiente atual (Supabase)

| Salvaguarda | Como funciona hoje |
|---|---|
| Isolamento por pessoa | Regras de acesso por linha em todas as tabelas; visitante sem login não tem permissão nas tabelas |
| Autenticação | Senha ou Google, com autenticador obrigatório para ler e gravar |
| Histórico | Alterações registradas pelo próprio banco, com valor anterior e novo |
| IA | Consentimento, limite de uso e verificação em duas etapas conferidos no servidor; só o endereço do app é aceito |
| Direitos do titular | Cópia dos dados e exclusão da conta em Privacidade; a exclusão exige cópia completa e login recente |

## 9. Folha de pagamento (Remuneração)

| Item | Tratamento |
|---|---|
| Dados guardados | Nome da fonte pagadora, competência, bruto, descontos, líquido e rubricas (código, nome e valor) |
| Dados que não são guardados | O PDF, nome, CPF, matrícula e dados bancários do contracheque |
| Finalidade | Histórico da renda, ficha anual, preparação do Imposto de Renda e referência em outras telas |
| Base | Ação do próprio titular: cada folha exige conferência e confirmação antes de salvar |
| Leitura do arquivo | Feita no aparelho; o PDF não é enviado |
| Acesso | Só o titular, com autenticador. A gravação passa por função própria e pode ser desligada por dois portões |
| IA | Perguntas sobre contracheque são respondidas no aparelho. Pergunta e resposta não vão ao provedor nem entram na memória do chat |
| Modo privacidade | Nenhuma tela consulta ou mostra a folha |
| Preferências no aparelho | Conta e dia do pagamento, sem valores e sem o nome da fonte em claro |
| Cópia e exclusão | A folha faz parte da cópia. A conta só é apagada se a folha copiada for a versão atual |

**Risco residual:** nomes de rubrica podem revelar informações sensíveis. Por isso os relatórios em CSV e PDF trazem o código e o valor, sem o nome da rubrica, e o texto das rubricas fica restrito às telas do titular.
