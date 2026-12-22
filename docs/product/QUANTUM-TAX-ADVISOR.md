# Quantum Tax Advisor — especificação reconciliada e Etapa Zero

**Origem:** especificação "Quantum Tax Advisor v1.0" do dono, de 16/12/2026, entregue no thread do projeto. Este arquivo registra a especificação **reconciliada com o repositório** e o resultado da Etapa Zero. O texto integral fica no thread; aqui ficam as decisões, o escopo executável e o checklist.

**Decisão do dono (16/12/2026):** o Tax Advisor fica **dentro do Módulo IR existente** (`currentPage === 'ir'`, `src/features/ir/IRPage.tsx`). Não criar módulo, menu ou rota separados.

**Fila:** os itens `TAX-*` deste arquivo entram em [Pendências](../PENDENCIAS.md) como linha **TX01**. Estado de cada item: `PLANEJADO → EM_DESENVOLVIMENTO → PR_ABERTO → CI_APROVADO → MERGEADO → DEPLOYMENT_PUBLICADO → VALIDADO_EM_PRODUCAO → CONCLUIDO` (ou `BLOQUEADO`). Mesclado não significa publicado; publicado não significa validado.

Documentos de apoio: [registro de regras](../tax/RULE-REGISTRY.md) · [vetores de teste oficiais](../tax/TEST-VECTORS.md).

## 1. Princípios que não mudam

- O **motor determinístico** calcula; a **base normativa homologada** define a regra; a IA só explica, pesquisa e recomenda. Nenhum cálculo depende da IA.
- Centavos inteiros (`Centavos`) e `decimal.js`, que já é dependência do projeto. Sem `parseFloat`, `Number(valor)` ou `Math.round(valor * 100)` (regra do `CLAUDE.md`).
- Toda regra tem fonte oficial, vigência por ano-calendário e versão. Regra de 2026 não se aplica a fato de 2025. Projeto de lei não alimenta cálculo.
- Resultado com dado essencial faltando sai como `partial` ou `blocked`, nunca como valor aparentemente definitivo. Regime não implementado aparece como **não suportado**.
- Restituição ≠ economia; diferimento ≠ isenção; retenção na fonte ≠ imposto definitivo; planejamento legal ≠ evasão.
- Custo adicional zero. Sem dados reais de folha, CPF, família ou saúde em testes, PRs, logs ou relatórios.
- IRRF já descontado na folha **não** gera nova saída em Movimentações (invariante do P15: o caixa é o líquido).

## 2. Etapa Zero — auditoria (16/12/2026, `main` em `3de3deb`)

| Ponto | Achado |
| --- | --- |
| `main` e produção | `3de3deb` (#1000) é o último deploy de Production da Vercel (20:47 UTC). |
| PRs abertos | Só [#1001](https://github.com/welitonsp/quantum-finance/pull/1001) (registro em `docs/PENDENCIAS.md` do lote #995–#1000). Nenhum PR tributário concorrente. ChatGPT/Codex trabalham em Remuneração/P15 e Compras/NFC-e: o Tax Advisor lê a Remuneração, não a reescreve. |
| Módulo IR | `IRPage.tsx` + `src/lib/irEngine.ts` (512 linhas, testes em `irEngine.test.ts`). Faz: rendimentos por categoria a partir de Movimentações (salário/freelance tributáveis; investimento e 13º exclusivos; isentos por categoria/tag), **ganho de capital mensal** com preço médio histórico, isenções de R$ 20 mil (ações) e R$ 35 mil (outros bens/cripto), compensação de prejuízo por classe, DARF 6015/4600 com vencimento e regra dos R$ 10,00, CSV. **Não faz:** tabela progressiva, IRRF, redutores da Lei 15.270, deduções, simplificado × completo, ajuste anual, restituição. |
| Remuneração | `annualTaxSummary.ts` separa, a partir da ficha anual do RHNet, rendimentos tributáveis/isentos/a revisar (sem o 13º), 13º, IRRF (separando o do 13º), previdência oficial e complementar, saúde, pensão alimentícia. Classificação só por escolha da pessoa, com sugestão por nome sob clique. Escolhas ficam na memória da tela. |
| Banco | 48 migrations. Folha salva (#960): `payroll_sources`, `payroll_monthly_records` (`gross_cents`, `withheld_cents` = **total de descontos**, não IRRF; `net_cents`), `payroll_rubric_entries` (rubrica por linha, `nature`, `category` só em descontos). RLS só-dono + `aal2`. Portão `payroll_write_control` ligado em 16/12. Nenhuma tabela tributária. |
| Dependentes/família | Não existem no app (só grupos de despesa compartilhada). |
| Investimentos/Patrimônio | Patrimônio é uma tela agregadora; investimentos vivem como Movimentações com tags (`compra-ativo`, `venda-ativo`, `ativo:`, `qtd:`). |
| IA | Função de borda `quantum-ai` (Gemini, consentimento, MFA, limite de uso). Sem recuperação de fontes oficiais. |
| Workflows | `ci.yml` (typecheck, lint, testes, build, E2E, bundle), `security.yml`, `supabase-sql.yml` e outros. GitHub Actions é a infraestrutura gratuita viável para a coleta diária (ver §4). |
| Rede desta sessão | Sites `gov.br`, LexML, Câmara, Senado e BCB **bloqueados** no contêiner do Claude (proxy). Normas foram lidas por consulta web e conferidas no Planalto e na Receita; endpoints de API **não** foram validados daqui. |

**Conclusão:** reaproveitar `irEngine` (ganho de capital e DARF) e `annualTaxSummary` (classificação da folha). O que falta é o núcleo do ajuste anual, que é o primeiro bloco de código.

## 3. Arquitetura física (adaptada ao repositório)

A arquitetura conceitual da especificação (Collector, Law Engine, Tax Engine, Reconciliation, Intelligence, Experience) vira módulos de código dentro de `src/features/ir/`, sem microsserviços nem banco novo nesta fase:

| Componente | Onde | Estado |
| --- | --- | --- |
| Base normativa | `src/features/ir/tax/rules/` — regras versionadas por ano-calendário, em código revisado por PR, com metadados da §7.2 da especificação | lote 2 |
| Tax Engine | `src/features/ir/tax/` — funções puras: IRRF mensal, ajuste anual, simplificado × completo, memória de cálculo | lote 2 |
| Reconciliação | adaptador puro `Remuneração → entradas do motor` (ficha anual e, depois, folhas salvas) | lote 3 |
| Experiência | painel "Ajuste anual" no Módulo IR | lote 3 |
| Coleta legislativa | workflow agendado no GitHub Actions que baixa páginas oficiais, calcula hash e **abre issue** quando mudam; nunca altera regra em produção | TAX-005/006 |
| Inteligência | recomendações determinísticas (PGBL, simplificado × completo) antes de qualquer IA. A IA não ganha camada própria: o Tax Advisor entra no "cérebro" já existente, isto é, o roteador do Agente (`intentRouter` → `buildQueryContext` em `src/features/ai-agent/queryContextBuilder.ts`) recebe uma intenção de imposto que injeta o resultado do motor no prompt do Quantum AI, e o `insightsEngine` local pode exibir alertas tributários | fase 4 |

Regras em código (e não em tabela do banco) porque: homologação = revisão de PR + testes de referência; histórico = git; custo zero; nenhuma migration. Tabelas `tax_*` só quando houver dado privado a guardar (cenários, dependentes), cada uma com migration autorizada pelo dono.

## 4. Fontes oficiais — viabilidade

Nada abaixo foi testado por chamada de API a partir desta sessão (rede bloqueada). "Validar" = teste de contrato num workflow do GitHub Actions, que tem internet.

| Fonte | Uso | Situação conhecida | Próximo passo |
| --- | --- | --- | --- |
| Planalto (leis compiladas) | Texto legal | Páginas HTML públicas, sem API | Hash diário da página das leis monitoradas |
| Receita — "Tributação de 2026" | Tabelas homologadas | Página HTML pública, sem API; usada para homologar as regras de 2026 | Hash diário; diferença abre issue |
| LexML | Descoberta de normas | Interface SRU pública | Validar endpoint e formato (XML: parser sem entidades externas) |
| Câmara — Dados Abertos | Projetos de lei (só alerta prospectivo) | API REST pública | Validar contrato |
| Senado — Dados Abertos | Normas e tramitação | API pública | Validar contrato |
| DOU (in.gov.br) | Publicações | Download estruturado (INLABS) exige cadastro | Avaliar com o dono; sem cadastro, só páginas públicas |
| BCB SGS/PTAX | Selic, câmbio | API pública | Validar quando houver cálculo que dependa disso |
| RHNet, e-CAC, gov.br pessoal | Dados do contribuinte | **Sem API pública; acesso autenticado** | Fora do escopo: não automatizar login nem contornar CAPTCHA |

Nenhum dado pessoal é enviado a essas fontes.

## 5. Backlog reconciliado

IDs `TAX-*` são os da especificação; a coluna "Repo" diz o que já existe.

| ID | Entrega | Repo hoje | Lote |
| --- | --- | --- | --- |
| TAX-000 | Auditoria | este documento | 1 |
| TAX-001 | Arquitetura e contratos | §3 + contrato de resultado no lote 2 | 1–2 |
| TAX-002 | Base normativa versionada | [registro](../tax/RULE-REGISTRY.md); código no lote 2 | 1–2 |
| TAX-003/004 | Motor determinístico e testes oficiais | — | 2 |
| TAX-005–010 | Conectores, monitoramento, vigência, alterações, homologação, cache | — | 4 |
| TAX-011 | IRRF mensal (tabela + redutor 2026) | — | 2 |
| TAX-012/013/014 | Ajuste anual, deduções, simplificado, redutor anual | — | 2 |
| TAX-015 | Tributação exclusiva (13º) | 13º separado na Remuneração | 2–3 |
| TAX-016 | Memória de cálculo | — | 2 |
| TAX-017 | Regimes especiais (RRA, Carnê-Leão, exterior, altas rendas) | — | depois, um por PR |
| TAX-018 | Investimentos e ganho de capital | **existe** em `irEngine` | reaproveitar |
| TAX-019/020 | Remuneração e conciliação | resumo anual existe, sem ligação ao IR | 3 |
| TAX-021–024 | Movimentações, Investimentos, Patrimônio, Planejamento/Gêmeo | rendimentos por categoria existem | 5+ |
| TAX-025–033 | Recomendações, família, MEI, PGBL, auditoria de retenção, calendário, alertas, consultor | — | 5+ |
| TAX-034–039 | Painel, conformidade, simulador, relatórios, leitura documental, acessibilidade | painel atual do IR | 3+ |
| TAX-040–044 | Homologação | — | contínuo |

**Lotes:** 1 = este registro (docs). 2 = regras de 2026 + motor puro + vetores oficiais (sem UI, sem banco) — `src/features/ir/tax/`, entregue junto com o lote 1 no mesmo PR. 3 = ligação com a Remuneração e painel "Ajuste anual" no Módulo IR. 4 = **planejamento tributário** (seções 11–13 da especificação): motor de recomendações determinístico com os estados `ELIGIBLE`…`SUSPENDED`, cada estratégia com fundamento legal, economia estimada, desembolso, benefício líquido e prazo — primeiro simplificada × completa, dependentes × declaração separada (cenários sintéticos da §12.1 da especificação) e simulador PGBL × sem contribuição; o painel mostra "o que fazer antes de 31/12". 5 = **guia de preenchimento da declaração** ("contador embutido"): a partir dos dados do app, mostrar ficha por ficha do programa da Receita — Rendimentos Tributáveis Recebidos de PJ, Isentos e Não Tributáveis, Sujeitos à Tributação Exclusiva, Pagamentos Efetuados, Dependentes, Bens e Direitos, Dívidas e Ônus Reais — o valor sugerido, a origem no app (rubrica, lançamento, conta), o documento que comprova e o que ainda falta conferir. Inclui uma conferência de coerência (rendimentos isentos informados, patrimônio completo, evolução patrimonial compatível com a renda), que também ajuda quem usa a declaração em análise de crédito. Regras: só valores que correspondem à realidade e ao documento; nenhum campo é preenchido para "melhorar" a imagem; códigos de ficha conferidos no manual oficial do exercício antes de cada uso; o texto deixa claro que é orientação e não substitui contador nem o programa da Receita. 6 = monitor de fontes no GitHub Actions. Depois, um regime ou recomendação por PR.

## 6. O que depende do dono

- Qualquer migration (tabelas `tax_*`, dependentes, cenários): autorização específica; a dispensa de backup do #960 não vale.
- Cadastro no INLABS (DOU), se quiser o feed estruturado.
- Liberar hosts oficiais na rede das sessões do Claude, se quiser validação de contrato fora do GitHub Actions.
- Classificação de verbas ambíguas (AC4, diárias, indenizações de militares estaduais): o app só sugere; a decisão é da pessoa, com documento.

## 7. Consultoria individual de IRPF · 19/12/2026

Controle único em [TX01](../PENDENCIAS.md). Esta seção detalha o escopo dos itens existentes. A tabela da seção 5 retrata o diagnóstico inicial. Base desta revisão em d44abbe, ano-calendário 2026, exercício 2027. Valores de outros exercícios exigem regra própria.

### O que a pessoa precisa decidir

Primeiro identificar pagamentos que já aconteceram e divergências que precisam de comprovante. Depois simular escolhas futuras. Mostrar imposto devido antes e depois, modelo escolhido em cada caso, valor pago, dedução aproveitável, parcela acima do limite, prazo, documento, dispositivo legal, versão e motivo de eventual bloqueio. Separar imposto devido, retenções e saldo da declaração. Não somar cenários independentes. Recalcular o conjunto de escolhas para evitar dupla contagem.

O motor já recebe totais da folha e campos manuais. A comparação familiar atual aceita uma pessoa de cada vez. O chat local consulta um resumo do último ajuste. A primeira entrega desta revisão simula um pagamento adicional de saúde, instrução ou PGBL em memória. Pressupõe elegibilidade confirmada pela pessoa. Não valida documentos, não classifica despesas novas e não grava hipóteses.

### Ordem de implementação e critérios de aceite

| Itens | Decisão | Evidência exigida antes de recomendar |
| --- | --- | --- |
| TAX-019–021 | O que já paguei e ainda não conferi? | Conciliar folha, informe, movimentações, notas e recibos por beneficiário, pagador, prestador, data e valor. Identificar estorno, reembolso, parcela patronal e duplicidade. Uma cobrança de IPASGO vista na folha e no informe conta uma vez. Divergência pede conferência. Reembolso de outro ano exige tratamento próprio. |
| TAX-025–033 | Quem pode entrar na declaração? | Separar cadastro ativo, beneficiário do plano e dependente fiscal. Conferir vínculo, idade, estudos, renda, guarda, ano, declaração de terceiros e exceções. Incluir renda, bens e retenções de cada pessoa. Comparar imposto familiar nas combinações permitidas. Tratar alimentando separadamente. |
| TAX-013, 021 | Ainda aproveito escola ou saúde? | Classificar ensino por modalidade, separar material e transporte, limitar por pessoa. Saúde exige ônus efetivo, serviço elegível e comprovação. Identificar recibo eletrônico quando exigível. Mostrar valor pago integral e dedução separadamente. |
| TAX-025–033 | Quanto aportar? | Distinguir PGBL, Fapi, VGBL e planos de servidor. Verificar regime do militar, exceções, contribuição do patrocinador, aportes anteriores e base elegível. Não presumir enquadramento pelo texto da folha. Comparar liquidez, taxas e imposto futuro antes de estimar benefício líquido. |
| TAX-013, 017 | Que outras regras podem se aplicar? | Triar pensão formal e despesas previstas no título, Livro Caixa de profissional autônomo, encargos de aluguel pagos pelo locador, rendimentos acumulados, isenções de aposentadoria, reserva ou reforma e ganhos imobiliários. Separar exclusões de rendimento, isenções e deduções. Validar cada regime em PR próprio. |
| TAX-025–033 | Posso destinar parte do imposto? | Verificar fundos da infância e da pessoa idosa, cultura, audiovisual, esporte, reciclagem, Pronon e Pronas/PCD por vigência, projeto aprovado, limites conjuntos e individuais e momento da doação. Não apresentar destinação como lucro. |
| TAX-034–044 | Posso confiar no resultado? | Exibir pendências antes de valores. Chat explica apenas cenários calculados. Registrar versão, fonte, memória, teste de fronteira e confronto com programa oficial do exercício quando disponível. Suspender recomendações afetadas por regra pendente, renda incompleta ou regime não coberto. |

### Extrato → IR: usar o pagamento sem lançar de novo (TAX-013/021)

**Estado em 22/12/2026:** o fluxo principal foi integrado pelos #1091 e #1100; os requisitos abaixo são critérios de produto e de aceite, não uma declaração de homologação integral. O checklist único TX01 ainda exige homologação autenticada (dados sintéticos) e conferência de persistência e confirmação em lote. Nenhuma migração é autorizada por esta documentação.

**Experiência.** A importação bancária segue normalmente. Após gravar as movimentações, mostrar só um resumo opcional quando houver sugestões: “Encontramos possíveis despesas para o IR” → **Ver no IR**. Não fazer a pessoa classificar uma lista no importador. No IR, exibir um cartão compacto **Pagamentos do extrato** para o ano selecionado, com contagem de sugestões, resumo do que já entrou na simulação e dois jeitos de agir:

1. **Revisar sugestões.** O reconhecimento inicial de saúde e educação reaproveita a triagem existente. Mostrar data, estabelecimento, valor e motivo da sugestão. Revisar beneficiário, comprovante e valores quando necessário. Permitir confirmar vários pagamentos selecionados e sem pendências de uma vez, ignorar ou desfazer. Itens ambíguos ficam para conferência, nunca pré-marcados para inclusão.
2. **Buscar um pagamento.** Mesmo sem sugestão, buscar no histórico do próprio titular por nome, período ou valor e selecionar um pagamento já registrado. Se não houver lançamento, orientar a registrá-lo uma vez em Movimentações, sem criar um extrato paralelo no IR. A entrada manual usa a mesma conferência e as mesmas restrições do caminho automático.

**Integração.** Vincular pelo identificador canônico da movimentação, ano-calendário e titular. Não criar nova movimentação nem copiar dados do extrato para um serviço externo. Só o valor líquido conferido que o usuário mandar incluir compõe a base da simulação; a tela identifica a origem e permite remover. Resolver conflitos com valores informados manualmente, folha/informe, estornos, reembolsos e documentos mistos antes de somar; quando não for possível separar com segurança, marcar pendência. Transferências e pagamentos de fatura não são a despesa original. O motor existente decide a parcela aproveitável conforme a regra homologada e o modelo; separar **valor pago**, **valor incluído na simulação** e **dedução aproveitada**. Não transmitir declaração.

**Aceite com dados fictícios.**
- Extrato reimportado ou mesmo pagamento escolhido pelos dois caminhos: um vínculo, sem lançamento ou dedução em duplicidade.
- Um pagamento não reconhecido automaticamente pode ser encontrado por valor e incluído após a mesma conferência, sem digitar novamente valor e data.
- Pagamento de R$ 350 e reembolso de R$ 150 vinculado: base de conferência R$ 200; reembolso pendente ou duplicado bloqueia a inclusão afetada.
- IPASGO já incorporado pela folha e comprovante misto sem detalhamento: não somar novamente nem inferir parcela elegível.
- Alterar valor, apagar, mudar de ano/titular ou perder acesso ao histórico invalida o vínculo afetado até nova confirmação; modo privado não expõe valores.
- Verificar o fluxo com histórico completo e indisponível, vários bancos, celular e desktop. Primeiro protótipo sem mudança de banco; decisões persistentes após recarregar/em outro dispositivo exigem solução de armazenamento já aprovada ou desenho e autorização separados. Não anunciar persistência onde só houver sessão.

Reaproveitar #1072 (triagem existente) e conferir em conjunto com #1081/#1082 (reembolsos e leitura de comprovantes); #1087 é opcional para fotos/escaneados, não pré-requisito para sugerir transações. Usar TX01 como controle único, sem criar um checklist paralelo.

### Fontes e manutenção

O workflow semanal monitora cinco páginas listadas em monitored-sources.json. Mudança gera revisão, sem atualizar o cálculo automaticamente. Ampliar TAX-005–010 com as fontes abaixo. Nenhum dado pessoal deve ser enviado aos serviços de legislação. Não guardar diagnóstico médico para triagem fiscal.

- [Tabela da Receita de 2026](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026), [Lei 9.250, arts. 8º, 10 e 35](https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm), [Lei 9.532, art. 11](https://www.planalto.gov.br/ccivil_03/leis/l9532.htm) e [IN RFB 1.500 anotada](https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=57670&visao=anotado).
- [Despesas dedutíveis](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/pagamentos-ou-doacoes/despesas-dedutiveis), [dependentes](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/perguntas-frequentes/imposto-de-renda/dirpf/deducoes/29-despesa-com-dependente) e [destinações](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/cidadania-fiscal/destinacao-irpf/destinacao-como-pessoa-fisica). Conferir o manual específico do exercício antes de ativar códigos e prazos.
- [API do Senado](https://legis.senado.leg.br/dadosabertos/api-docs/swagger-ui/index.html) para descoberta e [INLABS](https://inlabs.in.gov.br/acessar.php) para publicações. Integrações propostas. Distinguir proposição de norma publicada, data de publicação de início dos efeitos e alteração de página de alteração legal.
