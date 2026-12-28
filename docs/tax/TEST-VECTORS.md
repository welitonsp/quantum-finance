# Vetores de teste do IRPF

Casos que o motor do [Tax Advisor](../product/QUANTUM-TAX-ADVISOR.md) tem de reproduzir. Regras em [RULE-REGISTRY.md](RULE-REGISTRY.md). Todos os valores são fictícios.

- **Oficial** = exemplo publicado pela Receita; o resultado esperado vem da fonte, não do motor.
- **Manual** = conta feita à mão a partir das regras registradas, mostrada passo a passo, para cobrir o que a Receita não exemplificou. Não é evidência oficial.

## Mensal — ano-calendário 2026

| ID | Tipo | Entrada | Passos | Esperado |
| --- | --- | --- | --- | --- |
| M26-01 | Oficial ([RFB-NOT](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2025/dezembro/receita-federal-orienta-fontes-pagadoras-e-contribuintes-a-calcular-a-reducao-do-imposto-de-renda-a-partir-de-1o-de-janeiro-de-2026), consulta 16/12/2026) | rendimento 4.500,00; desconto simplificado | base 3.892,80; tabela 3.892,80 × 22,5% − 675,49 = 200,39; redução limitada a 200,39 | **0,00** |
| M26-02 | Oficial (idem) | rendimento 6.000,00; desconto simplificado | base 5.392,80; tabela 5.392,80 × 27,5% − 908,73 = 574,29; redução 978,62 − 0,133145 × 6.000 = 179,75 | **394,54** |
| M26-03 | Manual | rendimento 8.000,00; desconto simplificado | base 7.392,80; tabela 7.392,80 × 27,5% − 908,73 = 1.124,29; acima de 7.350,00, sem redução | **1.124,29** |
| M26-04 | Manual | rendimento 5.000,00; previdência oficial 500,00; melhor dedução | legais 500,00 < simplificado 607,20 → base 4.392,80; tabela 312,89; redução 312,89 | **0,00** |
| M26-05 | Manual | rendimento 2.000,00 | base abaixo de 2.428,80 | **0,00** |
| M26-06 | Manual (fronteira) | rendimento 7.350,00; desconto simplificado | redução 978,62 − 0,133145 × 7.350 = 978,62 − 978,61575 = 0,00425 → 0,00 (arredondamento, com aviso); tabela 6.742,80 × 27,5% − 908,73 = 945,54 | **945,54** |

## Anual — ano-calendário 2026 (exercício 2027)

A Receita não publicou exemplo numérico do ajuste anual com o redutor até 16/12/2026; todos os casos abaixo são manuais.

| ID | Entrada | Passos | Esperado |
| --- | --- | --- | --- |
| A26-01 | tributáveis 60.000,00; simplificado | desconto 12.000,00; base 48.000,00; tabela 48.000 × 22,5% − 8.105,85 = 2.694,15; redução até 2.694,15 | imposto **0,00** |
| A26-02 | tributáveis 72.000,00; simplificado | desconto 14.400,00; base 57.600,00; tabela 57.600 × 27,5% − 10.904,66 = 4.935,34; redução 8.429,73 − 0,095575 × 72.000 = 1.548,33 | imposto **3.387,01** |
| A26-03 | tributáveis 100.000,00; previdência oficial 11.000,00; 1 dependente; IRRF 9.000,00 | completo: 11.000 + 2.275,08 = 13.275,08; simplificado: 20% = 20.000 → teto 17.640,00 (maior); base 82.360,00; tabela 82.360 × 27,5% − 10.904,66 = 11.744,34; sem redução | imposto **11.744,34**, modalidade **simplificada**, saldo a pagar **2.744,34** |
| A26-04 | tributáveis 100.000,00; previdência oficial 14.000,00; 2 dependentes; IRRF 12.000,00 | completo: 14.000 + 4.550,16 = 18.550,16 (maior que 17.640,00); base 81.449,84; tabela 81.449,84 × 27,5% − 10.904,66 = 11.494,05; sem redução | imposto **11.494,05**, modalidade **completa**, restituição **505,95** |
| A26-05 | 13º de 10.000,00 com IRRF 1.500,00 junto com A26-02 | 13º é tributação exclusiva: não entra na base nem no IRRF compensável | igual a A26-02; IRRF do 13º listado à parte |
| A26-06 | tributáveis 700.000,00, sem conferir o que a lei deixa fora | tributação mínima de altas rendas | status **blocked** |
| A26-07 | ano-calendário 2024 | sem regra registrada | status **blocked** (não suportado) |
| A26-08 | tributáveis 60.000,01; sem deduções | simplificado: base 48.000,01; tabela 2.694,15; redutor 8.429,73 − 0,095575 × 60.000,01 = 2.695,23, limitado a 2.694,15 · completo: tabela 5.595,34 − 2.695,23 = 2.900,11 | imposto **0,00**, modalidade **simplificada** |
| A26-09 | tributáveis 88.200,00; sem deduções | simplificado no teto 17.640,00; base 70.560,00; tabela 8.499,34; redutor 8.429,73 − 8.429,715 = 0,015 → 0,02 (meio para cima, com aviso) | imposto **8.499,32** (ver ponto 3 do registro) |
| A26-10 | tributáveis 88.200,01 | acima da faixa do redutor | imposto **8.499,34**, sem redução |
| A26-11 | ficha anual de 2024 ou de 2027 no painel | ano sem regra registrada: o painel avisa e não usa as regras de outro ano | sem simulação |

Verificação aritmética de A26-04: 81.449,84 × 0,275 = 22.398,706 → 22.398,71 (fração de centavo: aviso); 22.398,71 − 10.904,66 = 11.494,05.

## Triagem e ficha salva · 18/12/2026

Casos de regressão sintéticos do ajuste anual de 2026, exercício de 2027.

| Caso | Dados | Resultado esperado |
| --- | --- | --- |
| A26-12 | R$ 550.000 tributáveis, R$ 30.000 de 13º e R$ 20.000 de outros rendimentos | No limite exato, a triagem não bloqueia. Um centavo a mais bloqueia, inclusive antes da dedução de 65 anos. |
| A26-13 | Titular R$ 590.000, candidato a dependente R$ 10.000,01 | Sem comparação ou economia estimada se o cenário conjunto está bloqueado. |
| A26-14 | Nove meses salvos e duas fontes | Simulação parcial, sem guia nem planejamento. Não consolidar as fontes automaticamente. Com 12 meses, a pendência da segunda fonte sai quando a pessoa informa os valores dela. |
| A26-15 | Troca de ano na ficha salva | A seleção pertence à fonte e ao ano ativos. Classificações anteriores são descartadas. |
| A26-16 | Duas fontes de R$ 4.000,00 por mês, sem retenção em nenhuma | Soma 96.000,00; simplificado no teto 17.640,00; base 78.360,00 × 27,5% − 10.904,66 = 10.644,34; acima de 88.200,00, sem redução. Imposto a pagar **10.644,34**. |

## Tributação mínima de altas rendas · 25/12/2026

Casos manuais. Tributáveis de 120.000,00 (simplificada: 102.360,00 × 27,5% − 10.904,66 = 17.244,34) e retenção de 20.000,00.

| Caso | Dados | Resultado esperado |
| --- | --- | --- |
| A26-17 | Outros 780.000,00; retenção de dividendos 10.000,00 | Base 900.000,00; alíquota 5%; mínimo 45.000,00; complemento 27.755,66; saldo a pagar **15.000,00**. |
| A26-18 | Outros 1.080.000,00 e 1.880.000,00 | Base 1.200.000,00 e 2.000.000,00: 10%, **120.000,00** e **200.000,00**. |
| A26-19 | Exclusão de 300.000,00 e de 299.999,99 | No limite exato não há mínimo; um centavo acima há, com complemento **0,00**. |
| A26-20 | 13º de 10.000,00 (imposto 1.000,00), exclusão 10.000,00 e 4.000,00 pagos em definitivo | Complemento **22.755,66**. Pago em definitivo maior que o mínimo: complemento zero, nunca crédito. |

### HT08 — referências externas do mínimo bruto

A [tabela do Ministério da Fazenda](https://www.gov.br/fazenda/pt-br/acesso-a-informacao/perguntas-frequentes/isencao-irpf/isencao-irpf/tributacao-minima-para-altas-rendas/como-funciona-a-tributacao-minima), consultada em 25/12/2026, fornece a base, a alíquota e o mínimo bruto. A composição é sintética, com 120.000,00 tributáveis e o restante em outros rendimentos, sem exclusões. O teste mantém o resultado parcial. A tabela não valida o saldo após créditos ou retenções.

| Caso | Outros rendimentos | Base | Alíquota | Mínimo bruto |
| --- | ---: | ---: | ---: | ---: |
| A26-21 | 630.000,00 | 750.000,00 | 2,5% | 18.750,00 |
| A26-22 | 930.000,00 | 1.050.000,00 | 7,5% | 78.750,00 |

Os outros três pontos da tabela já aparecem em A26-19 (limite), A26-17 e A26-18. A cobertura desses pontos não mede a precisão em declarações reais.

### HT08 — sinal do saldo e ordem dos créditos

Vetores manuais de regressão sobre A26-17, AC 2026. Referência consultada em 25/12/2026, [art. 16-A, §§ 3º a 6º, introduzido pela Lei 15.270/2025](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm). Entradas sintéticas em reais. A estimativa continua parcial e exige revisão independente. Estes saldos não são exemplos oficiais.

Sem outros créditos, o mínimo de 45.000,00 menos o imposto anual de 17.244,34 deixa 27.755,66 de complemento. Após somar o imposto anual e descontar 20.000,00 de IRRF comum, restam 25.000,00 antes da antecipação sobre dividendos.

| Caso | Imposto definitivo adicional | Antecipação | Saldo esperado |
| --- | ---: | ---: | --- |
| A26-23 | 0,00 | 24.999,99 | Pagar 0,01 |
| A26-24 | 0,00 | 25.000,00 | Zero nos dois campos |
| A26-25 | 0,00 | 25.000,01 | Restituir 0,01 |
| A26-26 | 50.000,00 | 5.000,00 | Restituir 7.755,66 com alerta |

Em A26-26 o complemento fica em zero antes da antecipação. O excedente do imposto definitivo não gera crédito. A leitura em teste soma 5.000,00 à diferença de 20.000,00 menos 17.244,34. A confirmação da sobra no programa oficial continua pendente.

## Anual — ano-calendário 2025 (exercício 2026)

Casos manuais. Sem redução da Lei 15.270/2025.

| ID | Entrada | Passos | Esperado |
| --- | --- | --- | --- |
| A25-01 | tributáveis 100.000,00; previdência oficial 11.000,00; 1 dependente; IRRF 9.000,00 | simplificado no teto 16.754,34: base 83.245,66 × 27,5% − 10.853,78 = 12.038,78 · completo: deduções 13.275,08, base 86.724,92 → 12.995,57 | simplificada; a pagar **3.038,78** |
| A25-02 | tributáveis 60.000,00; simplificado | base 48.000,00 × 22,5% − 8.054,97 | **2.745,03** (em 2026 seria zero) |
| A25-03 | tributáveis 28.467,20 e 28.468,00; completo sem deduções | fronteira da faixa isenta; 28.468,00 × 7,5% − 2.135,04 = 0,06 | **0,00** e **0,06** |
| A25-04 | tributáveis 700.000,00 | a tributação mínima só vale a partir de 2026 | não bloqueia |
| A25-05 | proventos 65+ de 60.000,00 em 12 meses | 12 × 1.903,98 | isento **22.847,76** |

### TX01 · TAX-019–021 · Conferência familiar

Em `FamilyReview.test.tsx`, uma mensalidade fictícia de R$ 420,00 atribuída ao primeiro dependente aparece em educação. O total de R$ 300,00 de saúde da folha fica separado. Marcar o lançamento como já informado remove o valor do subtotal. IDs repetidos aparecem uma vez. IDs distintos com data, texto normalizado e valor iguais ficam visíveis para revisão e fora da soma. Uma devolução não vira despesa. Falha de leitura oferece nova tentativa.

Os subtotais são brutos e temporários. A conferência de informes já compara sete campos (#1080). A validação com ficha salva, a identificação de reembolsos vinculados, elegibilidade da pessoa e apuração do valor líquido continuam pendentes no TX01. Nenhuma marcação é enviada à declaração.

### TX01 · Contracheque mensal → ficha anual → IR

A base é a última revisão confirmada por competência e fonte. O contracheque alimenta a ficha assim que salvo. A ficha do RHNet permite conferir ou completar competências ausentes. O informe de rendimentos é uma referência de conferência e nunca uma segunda receita. O envio ao ajuste parte do consolidado revisado, sem transportar o salário líquido como rendimento tributável adicional.

Em PayrollSavePanel e SavedPayrollView, verificar acesso após gravação e reenvio idempotente, seleção de uma segunda fonte, recusa de revisão substituída e envio ao IR com meses ausentes. Mais de uma fonte ou menos de doze meses exige conferência antes do planejamento. Nenhum atalho cria lançamento em Movimentações.

## TX01 — Escopo e evidências

Corte de 21/12/2026 em [38f7764](https://github.com/welitonsp/quantum-finance/commit/38f7764ad8ba189714f128242e06089f97167a68). Esta matriz descreve o comportamento do sistema. A aprovação da suíte não certifica a legislação.

| Fase e itens | Implementação observada | Limite e aceite pendente |
| --- | --- | --- |
| 1. Conciliação · IT-011–015 | #1078–1080 comparam informe e ficha. #1091 e #1100 tratam comprovantes. #1101 verifica repetição e #1102 usa PDF sintético. | HT06, HT07, HT09, HT10, HT13–15. Salvar e reabrir com conta de teste Supabase, validar fonte, titular, última revisão e reembolso por beneficiário. |
| 2. Planejamento · IT-023–025, IT-030–032 | Ajuste anual com entradas informadas, cenário adicional (#1071) e conferência familiar (#1072). | HT03–06 e HT11. Validar projeções por mês, múltiplas fontes e cenários sem gravar hipóteses como fatos. |
| 3. Legislação · IT-020–022, IT-040–043 | [Registro do motor](../../src/features/ir/tax/rules2026.ts) restrito ao ano-calendário 2026, exercício 2027. | HT01, HT02, HT08 e HT12. AC 2025 e AC 2027 sem pacote. Manter bloqueio de altas rendas, revisar TAX-004 e exigir fonte, vigência e revisão independente antes de ativar regras. |
| 4. Auditoria · IT-033, IT-044–045 | [Conciliação](../../src/features/ir/tax/reconcileIncome.ts) distingue ausência de zero e mantém diferenças por campo. | Não compensar diferenças opostas. Medir erros por campo e duplicidades em amostra independente. |
| 5. Consultoria · IT-030–034 | O [motor](../../src/features/ir/tax/taxEngine.ts) compara modelos e separa o 13º. | Verificar elegibilidade, custo líquido, origem, memória de cálculo e explicação de cada bloqueio antes de recomendar. |

### Referência inicial de validação (IT-005)

- Corpus inicial do #1103 com 21 IDs, seis mensais e quinze anuais ou de fluxo. Só M26-01 e M26-02 estavam rotulados como oficiais. Nenhum dos 15 anuais está rotulado como exemplo oficial. Havia 16 IDs explícitos no [teste do motor](../../src/features/ir/tax/taxEngine.test.ts). O rastreio de A26-11 a A26-15 está ao final deste documento. Contagem de IDs não mede acurácia.
- [Playwright na main](https://github.com/welitonsp/quantum-finance/actions/runs/50713431547/job/156491919482) passou em 86 de 86 testes gerais. Um PDF sintético não estima a precisão de extração em documentos diversos. Cobertura fiscal revisada, completude, conciliação real, erro de previsão e acerto de sinal permanecem sem medição independente.
- Para cada novo caso, registrar ID, origem e data, ano e competência, versão, entrada sintética, resultado esperado independente em centavos ou motivo do bloqueio, revisão e SHA. Separar exemplos oficiais, cálculos manuais revisados e testes funcionais. Não gerar o esperado pelo motor avaliado.
- Exigir correspondência de todos os vetores obrigatórios no centavo salvo tolerância oficial documentada. Medir extração por campo correto sobre campos rotulados legíveis. Para projeções, congelar entradas por data e comparar com saldo final independente por antecedência. Separar bloqueados, empates, imposto e restituição. Sem denominador, exibir “sem medição”.
- Usar CI, emuladores e infraestrutura existentes, sem custo incremental. Não iniciar serviço pago ou usar dados pessoais.

### HT01 — Exercício e ano-calendário

O exercício 2027 do AC 2026 não habilita o AC 2027. Para o AC 2027 sem pacote, a retenção mensal e o ajuste anual devem bloquear. Mesmo havendo retenção informada, nenhum modelo pode ser selecionado ou saldo apresentado como restituição.

### HT02 — Retenção mensal com seleção automática

[Exemplos 2 a 5 da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/exemplos-de-aplicacao-da-lei-15-270-2025), conferidos em 21/12/2026. Testes em `taxEngine.test.ts`. Valores em reais.

| ID | Bruto | Contribuição | Dedução escolhida | Base | Tabela | Redução | IRRF |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| M26-07 | 4.000,00 | 373,41 | 607,20 | 3.392,80 | 114,76 | 114,76 | 0,00 |
| M26-10 | 5.000,00 | 509,60 | 607,20 | 4.392,80 | 312,89 | 312,89 | 0,00 |
| M26-08 | 6.000,00 | 649,60 | 649,60 | 5.350,40 | 562,63 | 179,75 | 382,88 |
| M26-09 | 7.607,20 | 0,00 | 607,20 | 7.000,00 | 1.016,27 | 0,00 | 1.016,27 |

A referência de M26-02 usa o simplificado e resulta em 394,54. M26-08 usa dedução legal e resulta em 382,88. O exemplo 1 da Receita mostra uma base divergente em 0,80 e fica fora da medição. TAX-004 continua aberto.

### Rastreabilidade dos testes anuais existentes

- A26-11 e A26-14 em `AnnualAdjustmentPanel.test.tsx` cobrem anos sem pacote e lacunas com mais de uma fonte.
- A26-12 em `taxEngine.test.ts` cobre a fronteira da triagem antes da parcela isenta.
- A26-13 em `taxPlanning.test.ts` bloqueia a comparação conjunta incompleta.
- A26-15 em `SavedPayrollView.test.tsx` reinicia a classificação ao trocar de ano e limita a seleção à fonte ativa.

### TAX-004 e HT05 · Demonstrativos sintéticos para revisão

Ano-calendário 2026, exercício 2027. Entidades e rubricas fictícias. Valores em reais. Cada caso tem 100.000,00 de rendimentos tributáveis do ajuste e 10.000,00 de previdência oficial. A contribuição mínima foi satisfeita. Sem outras deduções, retenções ou antecipações.

A referência é o [art. 11, §§ 6º e 7º, da Lei 9.532/1997](https://www.planalto.gov.br/ccivil_03/leis/l9532.htm), o [manual de despesas dedutíveis da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/pagamentos-ou-doacoes/despesas-dedutiveis) e a [tabela anual aplicável](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026). Os resultados são referências preliminares calculadas fora do motor. A ativação depende de revisão fiscal independente.

| ID | Regime informado no demonstrativo | Participante até o limite do ente | Excedente pago pelo participante | Aporte do ente | PGBL do participante |
| --- | --- | ---: | ---: | ---: | ---: |
| PC26-01 | Complementar de servidor público | 8.000,00 | 10.000,00 | 8.000,00 | 5.000,00 |
| PC26-02 | Complementar de servidor público | 5.000,00 | 0,00 | 5.000,00 | 15.000,00 |
| PC26-03 | Plano comum, contribuição própria de 18.000,00 | — | — | — | 5.000,00 |
| PC26-04 | Complementar de servidor público | 6.000,00 | 0,00 | 8.000,00 | 0,00 |

| ID | Contribuição própria sujeita ao teto | Dedução complementar | Base legal | Imposto legal | Imposto simplificado | Menor imposto |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| PC26-01 | 15.000,00 | 20.000,00 | 70.000,00 | 8.345,34 | 11.744,34 | Legal |
| PC26-02 | 15.000,00 | 17.000,00 | 73.000,00 | 9.170,34 | 11.744,34 | Legal |
| PC26-03 | 23.000,00 | 12.000,00 | 78.000,00 | 10.545,34 | 11.744,34 | Legal |
| PC26-04 | 0,00 | 6.000,00 | 84.000,00 | 12.195,34 | 11.744,34 | Simplificado |

O teto conjunto é 12.000,00. A dedução complementar soma a parcela própria comprovada até o limite do ente e a menor quantia entre o teto e as contribuições sujeitas a ele. A base legal subtrai 10.000,00 e a dedução complementar dos 100.000,00. A base simplificada é 82.360,00. A fórmula da faixa é base × 27,5% − 10.904,66. O rendimento tributável do ajuste está acima dos limites da redução anual e abaixo do início da tributação mínima, nas premissas da ficha.

Casos de conciliação para a mesma revisão:

- PC26-05. Um informe registra a mesma contribuição própria de PC26-01 que já aparece na folha. O valor deve ser conciliado e contado uma vez. O resultado esperado é o de PC26-01.
- PC26-06. Um informe traz um total de 26.000,00 com rubrica genérica, sem identificar a parte do participante ou a alíquota do ente. A identificação fica pendente. Esse total, sozinho, é insuficiente para calcular a dedução da parcela patrocinada.

### HT08 · Redutor da tributação mínima por fonte

Referência preliminar revisitada em 28/12/2026. [Lei 15.270/2025, art. 2º, que acrescenta os arts. 16-A e 16-B à Lei 9.250/1995](https://planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm). Estes vetores isolam a operação do art. 16-B, § 2º. A alíquota efetiva da pessoa física entra como parâmetro já apurado, sem inferência da alíquota nominal. Todos os dados são fictícios.

Para RD26-01 a RD26-04, cada fonte tem lucro contábil de R$ 1.000.000,00 antes dos tributos sobre a renda. IRPJ e CSLL devidos são, respectivamente por cenário, R$ 280.000,00, R$ 260.000,00, R$ 310.000,00 e R$ 390.000,00 em conjunto. A alíquota efetiva da pessoa física é fixada em 8% para isolar a aritmética. A categoria de cada pagadora é dada no cenário. O redutor é o montante distribuído vezes o excesso positivo da soma das alíquotas efetivas sobre o limite da categoria.

| ID | Dividendos | Efetiva PJ | Efetiva PF | Limite da categoria | Redutor preliminar |
| --- | ---: | ---: | ---: | ---: | ---: |
| RD26-01 | 100.000,00 | 28% | 8% | 34% | 2.000,00 |
| RD26-02 | 100.000,00 | 26% | 8% | 34% | 0,00 |
| RD26-03 | 200.000,00 | 31% | 8% | 40% | 0,00 |
| RD26-04 | 150.000,00 | 39% | 8% | 45% | 3.000,00 |

- RD26-05. Recebimentos de duas fontes, RD26-01 e RD26-03, com efetiva da pessoa física de 8% na premissa. O redutor soma R$ 2.000,00. O excesso negativo da segunda fonte não compensa a primeira.
- RD26-06. Falta a demonstração financeira da fonte. A elegibilidade fica pendente e nenhum redutor estimado é aplicado.
- RD26-07. A fonte informa lucro contábil zero e tributos positivos. A razão é indefinida. Sinalizar dados insuficientes para a apuração daquela fonte e conservar o saldo parcial.

A validação independente deve confirmar a apuração da alíquota efetiva da pessoa física pelo acréscimo de imposto mínimo atribuível aos dividendos, o tratamento por exercício da fonte, o regulamento aplicável às demonstrações, o arredondamento e a ordem dos créditos e da retenção no saldo do art. 16-A. O catálogo não valida o cálculo completo nem o resultado do programa oficial.