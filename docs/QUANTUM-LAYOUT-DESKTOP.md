# Quantum Finance: largura responsiva no desktop

O espaço não deve ser resolvido com zoom, alteração da escala global, nem alargando todos os cards da mesma forma. A página usa a largura disponível **depois** da navegação lateral.

| Uso | Padrão no desktop | Exemplo |
|---|---|---|
| Espaço de trabalho com tabelas, gráficos ou várias colunas | `quantum-page-workspace`, preenche a área útil da janela | Análises, Calendário, Planejamento e Compras |
| Fluxo focado de leitura ou preenchimento | `quantum-page-reading`, até 1.120 px | Copiloto e Simulador de compra |
| Diálogo, formulário curto ou texto dentro de uma página | Manter a largura local | Não aplicar os contêineres aos modais |

Os padrões entram em 1.024 px e não substituem os limites móveis. O AppShell reserva margem lateral e espaço da barra de rolagem no desktop. Tabelas largas podem ter rolagem própria; a página não deve rolar horizontalmente como consequência.

## Primeiro lote

Calendário, Cofre, Patrimônio, Planejamento, Linha do Tempo, Compras, Finanças compartilhadas, Análises, Copiloto, Simulador de compra, Centro de Simulação e Gêmeo Financeiro. A casca comum também recebe margens consistentes. Contas, Cartões, Hoje, Movimentações e Dívidas ainda precisam de verificação visual específica por rota; não presumir que a alteração da casca valida todos os cards. O ajuste de Contracheque, Ficha Anual e IRPF no #1050 permanece separado para evitar conflito. Ao incorporar esse lote, usar o mesma largura fluida nas três telas.

## Validação

- Conferir 320/390 px no celular, 1.024/1.280 px para notebooks e 1.440/1.736/1.920/2.560 px no desktop; testar com e sem navegação expandida quando possível.
- Conferir cartões, filtros, tabelas com valores fictícios longos, foco por teclado, leitura em claro e escuro e exportações afetadas. Preservar recorte, formato dos valores e todas as regras financeiras.
- Antes de homologar, conferir cada fluxo com dados sintéticos no ambiente apropriado. Um teste do AppShell não é aprovação visual de todos os módulos.
