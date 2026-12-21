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
| A26-06 | tributáveis 700.000,00 | tributação mínima de altas rendas não implementada | status **blocked** |
| A26-07 | ano-calendário 2025 | sem regra registrada | status **blocked** (não suportado) |
| A26-08 | tributáveis 60.000,01; sem deduções | simplificado: base 48.000,01; tabela 2.694,15; redutor 8.429,73 − 0,095575 × 60.000,01 = 2.695,23, limitado a 2.694,15 · completo: tabela 5.595,34 − 2.695,23 = 2.900,11 | imposto **0,00**, modalidade **simplificada** |
| A26-09 | tributáveis 88.200,00; sem deduções | simplificado no teto 17.640,00; base 70.560,00; tabela 8.499,34; redutor 8.429,73 − 8.429,715 = 0,015 → 0,02 (meio para cima, com aviso) | imposto **8.499,32** (ver ponto 3 do registro) |
| A26-10 | tributáveis 88.200,01 | acima da faixa do redutor | imposto **8.499,34**, sem redução |
| A26-11 | ficha anual de 2025 ou de 2031 no painel | ano sem regra registrada: o painel avisa e não usa as regras de 2026 | sem simulação |

Verificação aritmética de A26-04: 81.449,84 × 0,275 = 22.398,706 → 22.398,71 (fração de centavo: aviso); 22.398,71 − 10.904,66 = 11.494,05.

## Triagem e ficha salva · 18/12/2026

Casos de regressão sintéticos do ajuste anual de 2026, exercício de 2027.

| Caso | Dados | Resultado esperado |
| --- | --- | --- |
| A26-12 | R$ 550.000 tributáveis, R$ 30.000 de 13º e R$ 20.000 de outros rendimentos | No limite exato, a triagem não bloqueia. Um centavo a mais bloqueia, inclusive antes da dedução de 65 anos. |
| A26-13 | Titular R$ 590.000, candidato a dependente R$ 10.000,01 | Sem comparação ou economia estimada se o cenário conjunto está bloqueado. |
| A26-14 | Nove meses salvos e duas fontes | Simulação parcial, sem guia nem planejamento. Não consolidar as fontes automaticamente. |
| A26-15 | Troca de ano na ficha salva | A seleção pertence à fonte e ao ano ativos. Classificações anteriores são descartadas. |

### TX01 · TAX-019–021 · Conferência familiar

Em `FamilyReview.test.tsx`, uma mensalidade fictícia de R$ 420,00 atribuída ao primeiro dependente aparece em educação. O total de R$ 300,00 de saúde da folha fica separado. Marcar o lançamento como já informado remove o valor do subtotal. IDs repetidos aparecem uma vez. IDs distintos com data, texto normalizado e valor iguais ficam visíveis para revisão e fora da soma. Uma devolução não vira despesa. Falha de leitura oferece nova tentativa.

Os subtotais são brutos e temporários. Conferência de informes, identificação de reembolsos vinculados, elegibilidade da pessoa e apuração do valor líquido continuam pendentes no TX01. Nenhuma marcação é enviada à declaração.

### TX01 · Contracheque mensal → ficha anual → IR

A base é a última revisão confirmada por competência e fonte. O contracheque alimenta a ficha assim que salvo. A ficha do RHNet permite conferir ou completar competências ausentes. O informe de rendimentos é uma referência de conferência e nunca uma segunda receita. O envio ao ajuste parte do consolidado revisado, sem transportar o salário líquido como rendimento tributável adicional.

Em PayrollSavePanel e SavedPayrollView, verificar acesso após gravação e reenvio idempotente, seleção de uma segunda fonte, recusa de revisão substituída e envio ao IR com meses ausentes. Mais de uma fonte ou menos de doze meses exige conferência antes do planejamento. Nenhum atalho cria lançamento em Movimentações.
