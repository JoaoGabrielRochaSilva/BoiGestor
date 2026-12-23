# BoiGestor

O BoiGestor é uma aplicação web para gestão de rebanhos bovinos. Reúne o cadastro dos animais, o histórico de pesagens e os indicadores de vacinação, alimentação e produção em um só lugar.

O projeto foi desenvolvido em equipe durante as aulas de extensão da faculdade.

## Funcionalidades

- **Painel geral** com total de animais, peso médio, alertas de vacinação e gráficos por raça e tipo.
- **Cadastro do rebanho** com identificação individual, raça, tipo, peso e filtros para localizar registros.
- **Histórico de pesagens** com lançamentos por animal e gráfico de evolução do peso.
- **Controle de vacinação** com identificação de vacinas em dia, pendentes e atrasadas.
- **Relatórios de desempenho** com indicadores de alimentação e produção do rebanho.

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

O front-end usa a API local na porta 3000. Se você mudou a porta no `backend/.env`, ajuste a URL local em `scripts/config.js`.

O cadastro exige um nome de usuário e um e-mail únicos. A comparação de e-mails ignora maiúsculas e minúsculas e remove espaços nas pontas do endereço informado. Antes de publicar em um banco que já tenha e-mails duplicados, resolva esses registros para que a API consiga criar o índice único na inicialização.

### Segurança da API

A API autoriza o front-end em `https://joaogabrielrochasilva.github.io` e as origens locais do Live Server durante o desenvolvimento. Para adicionar outra origem, configure `CORS_ORIGENS` com URLs de origem separadas por vírgulas, sem o caminho da aplicação.

O limite por IP é de 20 tentativas de login sem sucesso e 10 requisições de cadastro a cada 15 minutos. Os contadores ficam na memória da instância. As sessões têm validade de 24 horas, são armazenadas no MongoDB e revogadas ao sair. Após a primeira publicação desta mudança, quem já estiver conectado precisará entrar novamente.

Novas senhas devem ter pelo menos 12 caracteres e até 72 bytes. Para alterar as credenciais ou remover a própria conta pela API, envie a senha atual em `senha_atual`. Alterar o usuário ou a senha invalida as sessões anteriores.

## Estrutura do projeto

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Interface principal com painel, cadastro, relatórios e vacinação |
| `Login/` | Telas de login e cadastro |
| `scripts/` | Navegação, gráficos, formulários e integração com a API |
| `estilos/` e `imagens/` | Estilos e recursos visuais da aplicação |
| `backend/` | Servidor Express, rotas, controladores e persistência no MongoDB |

## Comandos do backend

Execute os comandos abaixo dentro de `backend/`.

| Comando | Uso |
| --- | --- |
| `npm start` | Inicia a API |
| `npm run dev` | Inicia a API e reinicia o processo quando o código muda |
| `npm test` | Valida as proteções e respostas HTTP com dados de teste em memória |
| `npm run test:integracao` | Verifica a unicidade do cadastro e o isolamento dos rebanhos em um MongoDB real |
| `npm run verificar` | Mostra coleções, contagens e exemplos de documentos no MongoDB |
| `npm run migrar` | Importa dados da origem Supabase legada em uma migração pontual |

Para o teste de integração, inicie um replica set local e informe a porta via `MONGODB_URI_TESTE`. Por exemplo, execute `MONGODB_URI_TESTE=mongodb://127.0.0.1:27017 npm run test:integracao` no diretório `backend/`. A suíte cria e remove um banco exclusivo para o teste.

A migração legada lê `SUPABASE_URL` e `SUPABASE_KEY` do ambiente local.

## Licença

[MIT](LICENSE)
