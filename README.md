# BoiGestor

O BoiGestor é uma aplicação web para gestão de rebanhos bovinos. Reúne o cadastro dos animais, o histórico de pesagens e os indicadores de vacinação, alimentação e produção em um só lugar.

O projeto foi desenvolvido em equipe durante as aulas de extensão da faculdade.

## Funcionalidades

- **Painel geral** com total de animais, peso médio, alertas de vacinação e gráficos por raça e tipo.
- **Cadastro do rebanho** com identificação individual, raça, tipo, peso e filtros para localizar registros.
- **Histórico de pesagens** com lançamentos por animal e gráfico de evolução do peso.
- **Controle de vacinação** com identificação de vacinas em dia, pendentes e atrasadas.
- **Relatórios de desempenho** com indicadores de alimentação e produção do rebanho.
- **Lactação** com histórico por parto, produção registrada por ciclo e agenda de secagens.

### Acompanhamento de lactação

No cadastro de uma leiteira, informe a situação inicial. Para uma vaca adquirida em lactação ou seca, informe também o último parto e, quando aplicável, a secagem. Ative o acompanhamento reprodutivo para lançar novos partos em **Relatório → Matrizes**. Cada parto inicia uma lactação, mesmo sem ficha da cria. Se a data coincidir com o parto inicial, o sistema mantém um único ciclo.

Em **Relatório → Leite**, selecione a vaca para consultar o histórico. Com o período terminando hoje, é possível corrigir a situação inicial, registrar a secagem ou limpar a data para desfazê-la. A agenda mostra as sugestões vencidas e dos próximos 30 dias, calculadas 60 dias antes do parto previsto. A confirmação é manual.

A secagem marca o primeiro dia sem produção. O sistema bloqueia leite no período seco e para novilhas antes do parto. Novas medições exigem lactação válida. Medições antigas sem ciclo continuam visíveis com um aviso na ficha. Para conciliá-las, confira o último parto em Situação inicial ou em Matrizes. Não estime a data do parto com base nos litros registrados. O histórico soma apenas os litros registrados desde o início de cada ciclo até a data de consulta, independentemente do início do filtro. A média das vacas em lactação considera as que estão em lactação na data final e têm medições no período.

### Integridade do histórico

- O cadastro usa limites de consistência de 365 dias de idade no primeiro parto, quando o nascimento é conhecido, e 180 dias entre partos. Os dois parâmetros estão em `backend/services/integridadeAnimal.js`.
- A correção de partos preserva o ciclo de cada medição. Se um lançamento passar para outro ciclo ou ficar sem ciclo, a operação é recusada. O sistema também verifica os vínculos após uma mudança de finalidade.
- Cada inclusão de leite cria um registro diário único. Para mudar o valor, use **Editar** no histórico. A API exige o identificador e a revisão atual na correção e na exclusão. Após a saída do animal, os lançamentos individuais ficam protegidos.
- Pesagens e leite não podem ter datas futuras. A alteração do nascimento considera o histórico existente. A troca de tipo ou sexo respeita as funções reprodutivas já registradas.

## Telas da aplicação

As capturas foram feitas com um rebanho fictício.

### Painel geral

Visão geral do rebanho, com indicadores e gráficos por raça e tipo.

![Painel geral do BoiGestor com indicadores e gráficos do rebanho](docs/imagens/painel-geral.png)

### Animais

Listagem do rebanho com acesso ao cadastro, aos filtros e às ações de cada animal.

![Tela de animais com identificação, raça, tipo, peso e situação vacinal](docs/imagens/animais.png)

### Vacinação

Resumo da situação vacinal e listagem por animal.

![Tela de vacinação com os totais por situação e a lista de animais](docs/imagens/vacinacao.png)

## Tecnologias

| Camada | Tecnologias |
| --- | --- |
| Interface | HTML, CSS, JavaScript, jQuery e Simple-DataTables |
| Visualização | Chart.js e painel incorporado do Power BI |
| API | Node.js, Express e bcrypt |
| Banco de dados | MongoDB |

## Como executar localmente

Você vai precisar de Git, Node.js 20.19 ou posterior, npm e uma instância MongoDB local ou do Atlas. Para servir a interface, os passos abaixo usam a extensão Live Server do VS Code.

### 1. Clone o repositório

```bash
git clone https://github.com/JoaoGabrielRochaSilva/BoiGestor.git
cd BoiGestor
```

### 2. Configure e inicie a API

Crie o arquivo `backend/.env` com as configurações do seu ambiente. O exemplo usa uma instância MongoDB local.

```dotenv
MONGODB_URI=mongodb://127.0.0.1:27017
DB_NAME=boiGestorDB
PORT=3000
```

Para usar o Atlas, preencha `MONGODB_URI` com a URI da sua instância e autorize o acesso do seu IP no Atlas. Mantenha o arquivo `.env` fora do Git.

Na raiz do repositório, execute:

```bash
npm --prefix backend ci
npm --prefix backend start
```

Acesse [http://localhost:3000](http://localhost:3000) para confirmar que a API está respondendo.

### 3. Abra a interface e crie uma conta de teste

No VS Code, abra `Login/login.html` com o Live Server e clique em **Cadastre-se**. Preencha nome, e-mail, usuário e senha. Após o cadastro, a aplicação volta à tela de login para você entrar com a conta que acabou de criar.

A configuração do projeto serve as páginas pelo Live Server sem injetar o script de recarga automática. Atualize a página manualmente após editar o front-end.

O front-end usa a API local na porta 3000. Se você mudou a porta no `backend/.env`, ajuste a URL local em `scripts/comum/config.js`.

O cadastro exige um nome de usuário e um e-mail únicos. A comparação de e-mails ignora maiúsculas e minúsculas e remove espaços nas pontas do endereço informado. Antes de publicar em um banco que já tenha e-mails duplicados, resolva esses registros para que a API consiga criar o índice único na inicialização.

### Segurança da API

A API autoriza o front-end em `https://joaogabrielrochasilva.github.io` e as origens locais do Live Server durante o desenvolvimento. Para adicionar outra origem, configure `CORS_ORIGENS` com URLs de origem separadas por vírgulas, sem o caminho da aplicação.

O limite por IP é de 20 tentativas de login sem sucesso e 10 requisições de cadastro a cada 15 minutos. Os contadores ficam na memória da instância. As sessões têm validade de 24 horas, são armazenadas no MongoDB e revogadas ao sair. Após a primeira publicação desta mudança, quem já estiver conectado precisará entrar novamente.

Novas senhas devem ter pelo menos 12 caracteres e até 72 bytes. Para alterar as credenciais ou remover a própria conta pela API, envie a senha atual em `senha_atual`. Alterar o usuário ou a senha invalida as sessões anteriores.

Contas antigas com senha válida são migradas para bcrypt ao entrar. O comando `npm run verificar` mostra quantas contas ainda estão sem um hash bcrypt reconhecido e ajuda a planejar a retirada dessa compatibilidade.

### Segurança da interface

A política de conteúdo (CSP) dos arquivos HTML permite scripts da própria origem e do CDN configurado. As dependências de CDN usam integridade de sub-recurso. A CSP bloqueia blocos de estilo inline e permite atributos de estilo dinâmicos usados pelo jQuery. Ao atualizar uma dependência, atualize a URL com versão e o hash de integridade. Renderize dados de usuários e da API com `textContent` ou nós de texto, inclusive em mensagens e tabelas.

O navegador guarda o token de sessão em `localStorage`, e a API recebe o token pelo cabeçalho `Authorization`. A sessão armazenada no MongoDB tem expiração e revogação no servidor.

A aba Estatística incorpora um link do Power BI no modo público. Use somente dados autorizados para divulgação no relatório incorporado. [Publicar na Web do Power BI](https://learn.microsoft.com/pt-br/power-bi/service-publish-to-web)

## Estrutura do projeto

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Interface principal com painel, cadastro, relatórios e vacinação |
| `Login/` | Telas de login e cadastro |
| `scripts/comum/` e `scripts/acesso/` | Cliente HTTP, componentes, navegação, login e cadastro |
| `scripts/rebanho/` e `scripts/rebanho/arquivados/` | Animais ativos, pesagens, saída, consulta, restauração e exclusão |
| `scripts/painel/`, `scripts/relatorios/`, `scripts/vacinacao/` e `scripts/genetica/` | Indicadores e funções por domínio. Lactação e matrizes ficam em relatórios |
| `estilos/base/`, `estilos/componentes/` e `estilos/modulos/` | Paleta, layout e responsividade, componentes reutilizáveis e estilos das abas |
| `imagens/` | Recursos visuais |
| `backend/` | API Express, regras de negócio e persistência MongoDB |

### Onde fazer alterações

Os scripts clássicos dividem o escopo global. Mantenha a ordem dos scripts com `defer` no `index.html`, com `scripts/comum/config.js` antes dos módulos e `scripts/comum/navegacao.js` por último. Ao mover um recurso, confira também as duas páginas em `Login/`, os caminhos de imagens relativos ao CSS e os testes em `test/`.

No servidor, `backend/controllers/relatorioController.js` delega as operações de relatório a `backend/services/desempenhoService.js`. Esse serviço coordena o acesso aos DAOs e usa os cálculos de `relatorioService.js`. A comparação de descendentes em Genética fica em `descendentesService.js`.

- **Identidade visual.** Altere `estilos/base/variaveis.css` para mudar cores, sombras e valores compartilhados de raio, espaçamento e transição. A cor principal dos botões usa `--cor-marca`. Os cards de resumo usam `--sombra-card` e `--sombra-card-hover`. Os gráficos leem as cores do mesmo arquivo. O `style.css` carrega os estilos da área autenticada na ordem da cascata. As regras responsivas e as de relatórios entram depois.
- **Interface.** Use o arquivo de dados da funcionalidade para chamar `requisitarJson`, em `config.js`, e o arquivo de interface correspondente para interagir com o DOM. A navegação fica em `navegacao.js`, os indicadores gerais em `painelInterface.js` e a paginação em `tabelasInterface.js`.
- **Mensagens.** Na área autenticada, use `notificarTexto(titulo, texto, tipo, dialog)` com `sucesso`, `erro` ou `aviso`. Identifique a operação e o registro afetado. Para erros de formulário, `notificarErroFormulario` usa o campo enviado pela API para levar o foco ao controle correspondente.
- **API.** As rotas associam métodos, URLs e middlewares. Os controladores recebem os dados da requisição, delegam aos serviços e definem a resposta HTTP. Os serviços validam regras de negócio e coordenam as operações. Os DAOs em `models/` concentram consultas e escritas no MongoDB. A conta autenticada vem de `req.usuarioId`, preenchido pelo middleware de sessão.

### Manutenção e testes

O [EditorConfig](.editorconfig) define quatro espaços por nível e finais de linha LF para HTML, CSS e JavaScript. Ao comentar uma rotina, explique as decisões que o código sozinho não deixa claras. Por exemplo, uma pesagem retroativa pode entrar no histórico sem mudar o peso atual da ficha.

Na raiz do repositório, execute os testes da interface e da API e verifique o diff antes de publicar.

```bash
node --test test/*.test.js
npm --prefix backend test
git diff --check
```

Mantenha o isolamento padrão entre os arquivos de teste do backend. As suítes HTTP substituem métodos de acesso aos dados e configuram o servidor para cenários diferentes. Executá-las no mesmo processo pode fazer uma suíte herdar a configuração da outra.

Para testes de navegador, use `contaTeste("local", pagina.url())` de `backend/integration/contaTeste.cjs` no processo Node depois de abrir o login. O utilitário confere o destino antes de ler `USER_LOCAL` e `SENHA_LOCAL` de `backend/.env`. O ambiente `producao` exige a página publicada e as chaves `USER_PRODUCAO` e `SENHA_PRODUCAO`. Use nomes sem acentos em configurações novas. A ausência de um valor interrompe o teste. Não registre o retorno nem o inclua nos scripts servidos ao navegador.

## Comandos do backend

Execute os comandos abaixo dentro de `backend/`.

| Comando | Uso |
| --- | --- |
| `npm start` | Inicia a API |
| `npm run dev` | Inicia a API e reinicia o processo quando o código muda |
| `npm test` | Valida as proteções e respostas HTTP com dados de teste em memória |
| `npm run test:integracao` | Verifica a unicidade do cadastro e o isolamento dos rebanhos em um MongoDB real |
| `npm run verificar` | Mostra coleções e contagens, incluindo contas sem hash bcrypt reconhecido |
| `npm run migrar` | Importa dados da origem Supabase legada em uma migração pontual |

Para o teste de integração, inicie um replica set local e informe a porta via `MONGODB_URI_TESTE`. Por exemplo, execute `MONGODB_URI_TESTE=mongodb://127.0.0.1:27017 npm run test:integracao` no diretório `backend/`. A suíte cria e remove um banco exclusivo para o teste.

A migração legada lê `SUPABASE_URL` e `SUPABASE_KEY` do ambiente local.

## Licença

[MIT](LICENSE)
