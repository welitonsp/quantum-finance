# Registro de regras tributárias (IRPF)

Fonte única dos parâmetros que o motor do [Tax Advisor](../product/QUANTUM-TAX-ADVISOR.md) pode usar. Uma regra só entra em cálculo com estado **ACTIVE** e para o ano-calendário a que se aplica. Mudança de valor = novo PR com fonte, data de verificação e vetor de teste.

Estados: `DISCOVERED → UNDER_REVIEW → VALIDATED → APPROVED → ACTIVE → SUPERSEDED/REVOKED` ou `REJECTED`. Aqui, **APPROVED** = conferido em duas fontes oficiais independentes (lei no Planalto e página da Receita) e **ACTIVE** = em código, com teste de referência verde e PR mesclado.

## Ano-calendário 2026 · exercício 2027

Verificado em 16/12/2026. Fontes:

- **[L15270]** Lei nº 15.270, de 26/11/2025 — [Planalto](https://www.planalto.gov.br/CCivil_03/_Ato2023-2026/2025/Lei/L15270.htm). Efeitos a partir de 01/01/2026 (art. 8º).
- **[L15191]** Lei nº 15.191, de 11/08/2025 (conversão da MP 1.294/2025) — [Planalto](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15191.htm). Tabela mensal a partir de maio de 2025.
- **[L9250]** Lei nº 9.250/1995, compilada — [Planalto](https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm).
- **[L9532]** Lei nº 9.532/1997, art. 11 (redação da Lei 10.887/2004) — [Planalto](https://www.planalto.gov.br/ccivil_03/leis/l9532.htm).
- **[L11482]** Lei nº 11.482/2007, art. 1º, parágrafo único: a tabela anual é a soma das tabelas mensais vigentes no ano — [Câmara, norma atualizada](https://www2.camara.leg.br/legin/fed/lei/2007/lei-11482-31-maio-2007-554796-normaatualizada-pl.html).
- **[RFB2026]** Receita Federal, "Tributação de 2026" (última atualização da página: 27/04/2026) — [gov.br](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026).
- **[RFB-NOT]** Receita Federal, notícia de dez/2025 com exemplos de cálculo — [gov.br](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2025/dezembro/receita-federal-orienta-fontes-pagadoras-e-contribuintes-a-calcular-a-reducao-do-imposto-de-renda-a-partir-de-1o-de-janeiro-de-2026).

Os textos do Planalto e da Câmara avisam que não substituem o DOU. A conferência no DOU fica no item TAX-009.

| ID | Regra | Valor | Dispositivo | Fontes | Estado |
| --- | --- | --- | --- | --- | --- |
| `irpf.2026.mensal.tabela` | Tabela progressiva mensal | até 2.428,80: 0 · até 2.826,65: 7,5% − 182,16 · até 3.751,05: 15% − 394,16 · até 4.664,68: 22,5% − 675,49 · acima: 27,5% − 908,73 | Lei 11.482/2007, art. 1º, XII | L15191, RFB2026 | APPROVED |
| `irpf.2026.mensal.reducao` | Redução mensal | até 5.000,00: até 312,89, limitada ao imposto · 5.000,01 a 7.350,00: 978,62 − 0,133145 × rendimentos tributáveis do mês · acima: zero | Lei 9.250, art. 3º-A | L15270, L9250, RFB2026 | APPROVED |
| `irpf.2026.mensal.reducao.13` | Redução também sobre o imposto exclusivo do 13º | — | art. 3º-A, § 3º | L15270 | APPROVED |
| `irpf.2026.mensal.simplificado` | Desconto simplificado mensal (opcional) | 607,20 (25% da faixa de alíquota zero) | Lei 9.250, art. 4º, § 2º | L9250, RFB2026, RFB-NOT | APPROVED |
| `irpf.2026.mensal.dependente` | Dedução mensal por dependente | 189,59 | Lei 9.250, art. 4º, III | L9250, RFB2026 | APPROVED |
| `irpf.2026.anual.tabela` | Tabela progressiva anual | até 29.145,60: 0 · até 33.919,80: 7,5% − 2.185,92 · até 45.012,60: 15% − 4.729,91 · até 55.976,16: 22,5% − 8.105,85 · acima: 27,5% − 10.904,66 | Lei 11.482, art. 1º, parágrafo único (soma das tabelas mensais: limites = 12 × os mensais; a Receita publica a parcela a deduzir pela continuidade entre faixas, ex.: 4.729,91 e não 12 × 394,16 = 4.729,92) | L11482, RFB2026 | APPROVED |
| `irpf.2026.anual.reducao` | Redução anual | até 60.000,00: até 2.694,15, limitada ao imposto · 60.000,01 a 88.200,00: 8.429,73 − 0,095575 × rendimentos tributáveis anuais · acima: zero | Lei 9.250, art. 11-A | L15270, L9250, RFB2026 | APPROVED |
| `irpf.2026.anual.simplificado` | Desconto simplificado anual | 20% dos rendimentos tributáveis, limitado a 17.640,00 | Lei 9.250, art. 10, X | L9250, RFB2026 | APPROVED |
| `irpf.2026.anual.dependente` | Dedução anual por dependente | 2.275,08 | Lei 9.250, art. 8º, II, c | L9250, RFB2026 | APPROVED |
| `irpf.2026.anual.instrucao` | Limite anual de instrução por pessoa | 3.561,50 | Lei 9.250, art. 8º, II, b | L9250, RFB2026 | APPROVED |
| `irpf.2026.anual.previdencia_complementar` | Dedução de previdência complementar (PGBL e fundos) | até 12% dos rendimentos tributáveis do ajuste; contribuição ao RGPS/RPPS dispensada para quem recebe aposentadoria ou pensão desses regimes. Excluir isentos e exclusivos do teto. | Lei 9.532/1997, art. 11, caput e § 5º (Lei 10.887/2004, art. 13) | L9532, [Manual RFB](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/pagamentos-ou-doacoes/despesas-dedutiveis) | UNDER_REVIEW |
| `irpf.2026.isencao65` | Parcela isenta de aposentadoria, pensão, reserva remunerada ou reforma (65+) | 1.903,98 por mês, só sobre esses proventos e a partir do mês dos 65 anos; no ajuste, meses de direito × 1.903,98 (sem o 13º). Vetores M65-01…03 e A65-01…05 em `taxEngine.test.ts`. 13º: parcela própria de até 1.903,98 (`irpf.2026.anual.isencao65.13`), informativa, pois o 13º é exclusivo na fonte | Lei 7.713/1988, art. 6º, XV, i (red. Lei 13.149/2015); 13º: Decreto 9.580/2018, art. 700, IV, c/c art. 711 (e IN RFB 1.500/2014, art. 13, § 6º, II), conferidos no Planalto em 17/12/2026 | RFB2026, [Planalto](https://www.planalto.gov.br/ccivil_03/leis/l7713compilada.htm), [RIR/2018](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/D9580.htm) | APPROVED |

### Pontos de interpretação registrados

1. **Base do redutor.** O redutor usa os **rendimentos tributáveis brutos** do mês (ou do ano), não a base de cálculo. O exemplo 2 da Receita (R$ 6.000,00) aplica o redutor sobre 6.000, não sobre 5.392,80.
2. **Ordem.** Deduções (ou desconto simplificado) → tabela → redução, limitada ao imposto da tabela.
3. **Arredondamento.** Nenhuma das fontes define o arredondamento de frações de centavo (7,5% × base, 0,133145 × rendimento). O motor arredonda ao centavo, meio para cima, e **registra um aviso na memória de cálculo** sempre que houver fração. **TAX-004, conferência de 25/12/2026:** as leis acima, a página "Tributação de 2026" e o manual do IRRF (MAFON 2023, trecho lido) não trazem a regra. Um texto técnico cita a IN RFB 2.060/2021, mas sem artigo, e ela não pôde ser aberta: não foi usada. A diferença possível é de um centavo por etapa. Confirmar com o programa da Receita quando sair o do exercício de 2027.
4. **Rendimentos de várias fontes.** Cada fonte aplica a redução mensal sozinha; a diferença aparece no ajuste anual (exemplo da Receita: duas fontes de R$ 4.000,00). O motor anual soma todas as fontes; a tela recebe até 20, e o guia mostra uma linha por fonte. Vetor A26-16.
5. **Tributação mínima de altas rendas (irpf-2026.4, 25/12/2026)**, `irpf.2026.anual.minimo`, estado APPROVED só para o texto legal. Lei 9.250/1995, art. 16-A, incluído pela Lei 15.270/2025 ([Planalto](https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm), [Câmara](https://www2.camara.leg.br/legin/fed/lei/2025/lei-15270-26-novembro-2025-798354-publicacaooriginal-177117-pl.html)).
   - **Base (§ 1º):** todos os rendimentos do ano, inclusive isentos e exclusivos, menos a lista fechada da lei. O app soma os tributáveis brutos antes da parcela 65+, o 13º, os demais rendimentos informados e os proventos a classificar. O que fica fora é informado pela pessoa, com a lista na tela; sem essa conferência, acima de R$ 600.000,00 o cálculo continua bloqueado.
   - **Alíquota (§ 2º):** zero até R$ 600.000,00; base ÷ 60.000 − 10, em %, até R$ 1.200.000,00; 10% a partir daí. A alíquota não é arredondada; só o imposto, ao centavo.
   - **Abatimentos (§§ 3º a 6º):** imposto do ajuste, imposto pago só na fonte ou em definitivo (inclui o do 13º) e, por último, a retenção de 10% sobre dividendos. O resultado entra no saldo da declaração. O complemento nunca é negativo; a sobra da retenção de dividendos abate o saldo, leitura dos §§ 5º e 6º ainda sem orientação oficial (há aviso).
   - **Fora do cálculo:** o redutor do art. 16-B (depende dos balanços da empresa) e as regras de titulares de cartório (§ 7º).
   - **Situação:** a Receita abriu [consulta pública](https://rotadajurisprudencia.com.br/2026/11/receita-federal-abre-consulta-publica-sobre-regulamentacao-da-tributacao-minima-das-altas-rendas/) da regulamentação, encerrada em 09/12/2026, sem norma final localizada em 25/12/2026. Por isso o resultado é sempre **parcial** e não libera planejamento nem guia.
6. **Planejamento com dependentes (lote 4).** O motor compara "juntos" (rendimentos, retenções e deduções do dependente somados aos do titular, mais a dedução por dependente) com "separados" (cada um na própria declaração). A regra de que o titular declara os rendimentos do dependente segue as orientações da Receita sobre dependentes; o dispositivo exato na IN RFB está pendente de registro (UNDER_REVIEW) e não muda a conta.

## Ano-calendário 2025 · exercício 2026

Verificado em 23/12/2026. Só o **ajuste anual** está em código (`rules2025.ts`, versão `irpf-2025.1`). Fontes: **[RFB2025]** Receita Federal, "Tributação de 2025" (última atualização da página: 27/04/2026) — [gov.br](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2025) — e as leis da seção anterior.

| ID | Regra | Valor | Dispositivo | Fontes | Estado |
| --- | --- | --- | --- | --- | --- |
| `irpf.2025.anual.tabela` | Tabela progressiva anual | até 28.467,20: 0 · até 33.919,80: 7,5% − 2.135,04 · até 45.012,60: 15% − 4.679,03 · até 55.976,16: 22,5% − 8.054,97 · acima: 27,5% − 10.853,78 | Lei 11.482, art. 1º, parágrafo único: 4 × a tabela de jan–abr (isento até 2.259,20, Lei 14.848/2024) + 8 × a de mai–dez (isento até 2.428,80, Lei 15.191/2025) | L11482, L15191, RFB2025 | APPROVED |
| `irpf.2025.anual.simplificado` | Desconto simplificado anual | 20%, limitado a 16.754,34 | Lei 9.250, art. 10, IX | L9250, RFB2025 | APPROVED |
| `irpf.2025.anual.dependente` | Dedução por dependente | 2.275,08 | Lei 9.250, art. 8º, II, c | L9250, RFB2025 | APPROVED |
| `irpf.2025.anual.instrucao` | Limite de instrução por pessoa | 3.561,50 | Lei 9.250, art. 8º, II, b | L9250, RFB2025 | APPROVED |
| `irpf.2025.anual.previdencia_complementar` | PGBL e fundos | 12% dos tributáveis, mesmas condições de 2026 | Lei 9.532, art. 11 | L9532 | UNDER_REVIEW |
| `irpf.2025.anual.isencao65` | Parcela isenta de 65 anos | 1.903,98 por mês; 13º com parcela própria | Lei 7.713, art. 6º, XV, i; RIR/2018, art. 700, IV | RFB2025 | APPROVED |

Não existem em 2025: a redução do imposto (arts. 3º-A e 11-A) e a tributação mínima de altas rendas (art. 16-A). A Lei 15.270/2025 só produz efeitos a partir de 01/01/2026 (art. 8º). A retenção mensal de 2025 teve duas tabelas, não é usada por nenhuma tela e segue sem suporte.

## Anos não suportados

| Ano-calendário | Situação |
| --- | --- |
| 2024 e anteriores | Sem regra registrada. |
| 2027 em diante | **Tabela não publicada.** Conferido em 24/12/2026: a [lista de tabelas da Receita](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas) vai até 2026 e a página de 2027 não existe. As leis em vigor não têm prazo final, mas há mudança em discussão ([PL 5397/2026](https://www12.senado.leg.br/radio/1/noticia/2026/09/21/projeto-atualiza-tabelas-de-reducao-do-imposto-de-renda-pelo-ipca), correção pelo IPCA) e a Lei 15.270, art. 6º, prevê uma política de atualização. Usar 2026 seria presumir que nada mudou: **não suportado**. O monitor vigia a lista e abre issue quando ela mudar. Ao publicar: criar `rules2027.ts`, vetores e atualizar `RULES_CHECKED_ON`. |
