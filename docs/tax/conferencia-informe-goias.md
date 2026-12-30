# Do contracheque ao informe anual de Goiás

Estudo de conferência · 30 de dezembro de 2026

## Objetivo e limites

Reconstruir os totais por fonte e ano a partir dos contracheques salvos ou de uma ficha financeira e confrontá-los com o comprovante de rendimentos. São caminhos alternativos. Somar a ficha e os contracheques do mesmo período duplicaria a renda. O resultado é uma estimativa para conferência. A fonte pode ter informado pagamentos fora da folha normal, retificações e ajustes de anos anteriores.

Na ficha anual, abra **Preparar Imposto de Renda** e escolha **Analisar pelo modelo de Goiás**. Confira as rubricas, inclusive as pendentes, antes de simular. Na simulação, escolha **Comparar ficha com o informe de Goiás**. Selecione os informes e confirme a correspondência de titular e fonte do ano. A conferência é feita com a ficha original. Edições posteriores da simulação não conciliam o documento original.

## O que é comparável

| Comprovante | Valor a reconstruir | Como investigar uma diferença |
| --- | --- | --- |
| 3.1 | Tributáveis sujeitos ao ajuste, inclusive férias tributáveis | Conferir as datas de pagamento, férias, retroativos, estornos e classificação dos proventos |
| 3.2 | Contribuição oficial da pessoa | No caso do SPSM, conferir a discriminação no informe. Não incluir patrocinador nem deduzir novamente contribuições exclusivas do 13º |
| 3.3 | Previdência complementar e Fapi | Conferir a parcela do participante no extrato e separar VGBL. Igualdade de totais não garante dedutibilidade integral |
| 3.4 | Pensão alimentícia descontada | Verificar beneficiário e título que fundamenta a dedução |
| 3.5 | IRRF ordinário | Separar o IR sobre o 13º e não confundir com o total dos descontos da folha |
| 4.3 | Diárias e ajudas de custo, com a AC4 de Goiás identificada na folha | Comparar o conjunto. O informe agregado não determina quanto foi AC4 |
| Demais itens do quadro 4 | Isentos classificados fora de 4.3 | Revisar cada hipótese, em especial verbas indenizatórias e isenções pessoais |
| 5.2 | IRRF exclusivo do 13º | Não somar ao IRRF do ajuste. O valor líquido do item 5.1 não é diretamente comparável ao bruto da ficha |
| 7 | IPASGO identificado como saúde em folha | Conferir os CNPJs, inclusive mudanças no ano. Consultar o portal quando indicado. Conferir coparticipações, beneficiários e reembolsos sem repetir pagamentos |

O quadro 6, de rendimentos recebidos acumuladamente, requer conferência separada. Uma ação judicial, por si só, não informa valor recebido nem sua natureza. A classificação do ajuste comum tampouco resolve automaticamente as exclusões da tributação mínima de altas rendas.

## Critérios e exemplo fictício

A diferença em centavos é o valor do informe menos o da ficha. Uma diferença positiva de um centavo e outra negativa de um centavo são duas divergências. Ausência de demonstrativo de saúde não é desconto zero. Sem classificação suficiente, os dois subtotais de isentos ficam sem comparação. Meses ausentes ou não liberados tornam a análise parcial. Um ano sem tabela implementada permite conferência documental, sem reaproveitar a tabela de outro ano.

Em doze folhas sintéticas, há por mês R$ 6.000 de subsídio, R$ 500 de AC4, R$ 150 de diárias e R$ 50 de auxílio-alimentação classificado como isento. O 13º bruto é de R$ 6.000. O total bruto é de R$ 86.400. Desse valor, R$ 72.000 são tributáveis no ajuste, R$ 8.400 são isentos e R$ 6.000 ficam no 13º. O item 4.3 soma R$ 7.800 e já inclui R$ 6.000 de AC4. Os outros R$ 600 do quadro 4 não entram no item 4.3.

O teste em `src/features/remuneracao/goPayroll.test.tsx` passa pelo agrupamento dos contracheques, pelas classificações, pela passagem ao IR e pela comparação com o informe fictício. A validação de equivalência com os pagamentos reais de um ano requer as rubricas e as datas de pagamento desse mesmo ano. O reconhecimento do formato do comprovante, isoladamente, não demonstra essa equivalência.

## Referências para conferência

- [IN RFB 2.060/2021, art. 4º e Anexo II](https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=122177&naoPublicado=&visao=anotado) e [Solução de Consulta Cosit 185/2024](https://normas.receita.fazenda.gov.br/sijut2consulta/anexoOutros.action?idArquivoBinario=74616) sobre o preenchimento do comprovante.
- [Lei estadual 15.949/2006, art. 5º](https://legisla.casacivil.go.gov.br/pesquisa_legislacao/80062/lei-ordinaria-15949) e [Despacho PGE-GO 914/2020, item 9](https://goias.gov.br/procuradoria/wp-content/uploads/sites/41/2018/05/Despacho914-7e1.pdf). A orientação estadual é específica à AC4. A referência ao item 4.3 é uma hipótese de conciliação do modelo de Goiás, não uma regra de classificação de todas as horas extras ou uma determinação federal de código.
- [Receita Federal, rendimentos do trabalho](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/manual-mir/rendimentos/rendimentos-do-trabalho) e [declaração pré-preenchida](https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/declaracao-pre-preenchida).
- [Sead Goiás, comprovante de rendimentos e IPASGO](https://goias.gov.br/administracao/servidores-do-estado-veja-como-acessar-comprovante-de-rendimentos-para-declaracao-de-ir/).
