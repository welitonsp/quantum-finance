# Matriz de acessos

Quem ou o que acessa cada parte do Quantum Finance hoje (Supabase + Vercel). Atualizada em 25/12/2026. Este arquivo é público: não escreva nomes de contas, chaves, endereços internos nem o resultado de uma revisão.

## Pessoas e serviços

| Recurso | Quem acessa | Nível | Como entra |
|---|---|---|---|
| App | Pessoa liberada na lista de contas | Só os próprios dados | Senha ou Google, mais o autenticador |
| App | Conta criada, mas não liberada | Nenhum dado | O banco recusa |
| App | Visitante sem login | Nenhum dado | Tela de entrada |
| Painel do Supabase | Dono do projeto | Administração | Conta própria com segundo fator |
| Painel da Vercel | Dono do projeto | Administração | Conta própria com segundo fator |
| Repositório no GitHub | Dono do projeto | Administração | Conta própria com segundo fator |
| Provedores de IA | Dono do projeto | Chaves e consumo | Conta própria com segundo fator |

O repositório é público para leitura. Só o dono grava, por PR com testes obrigatórios.

## Automações

| Automação | Para que serve | Credencial | Limite |
|---|---|---|---|
| Função `quantum-ai` | Repassa à IA o texto permitido | Segredo no Supabase | Exige sessão com autenticador, consentimento e cota diária |
| Função `lembrete-contas` | Envia o lembrete no celular | Código próprio guardado no banco | Leva só quantidades, sem nomes nem valores |
| Agendador do banco | Lança contas fixas e monta lembretes | Interna do banco | Só as rotinas previstas nas migrations |
| GitHub Actions | Testes, análises e monitores | Token temporário da execução | Leitura; os monitores também abrem e fecham avisos |
| Backup | Cópia cifrada do banco | Segredos do GitHub, cadastrados pelo dono | Desligado até o dono configurar |
| Assistentes de IA de desenvolvimento | Escrevem código e PRs | Conectores autorizados pelo dono | Produção, permissões e login só com autorização para cada caso |

## Revisão

- **A cada três meses e depois de qualquer incidente:** conferir quem tem conta em cada painel, os aplicativos conectados ao GitHub, os conectores dos assistentes e a lista de contas liberadas no app.
- **Ao perder um aparelho:** usar «Sair dos outros aparelhos» em Configurações e trocar a senha.
- **Ao encerrar um serviço:** retirar o acesso e trocar as chaves que ele conhecia.
- Registrar data e resultado fora deste repositório.
