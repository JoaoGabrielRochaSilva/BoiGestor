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

### 3. Crie uma conta de teste

Com o banco vazio, cadastre uma conta na API local. Substitua a senha abaixo por uma senha exclusiva para seu ambiente.

```bash
curl --fail-with-body http://localhost:3000/api/usuarios \
  -H 'Content-Type: application/json' \
  -d '{"username":"demo-local","senha":"SUBSTITUA_POR_UMA_SENHA_LOCAL"}'
```

### 4. Abra a interface

Em `scripts/config.js`, defina a URL da API como `http://localhost:3000/api`. Use a mesma porta escolhida em `backend/.env`.

No VS Code, abra `Login/login.html` com o Live Server e entre com a conta criada no passo anterior.

## Estrutura do projeto

| Caminho | Conteúdo |
| --- | --- |
| `index.html` | Interface principal com painel, cadastro, relatórios e vacinação |
| `Login/` | Tela de entrada |
| `scripts/` | Navegação, gráficos, formulários e integração com a API |
| `estilos/` e `imagens/` | Estilos e recursos visuais da aplicação |
| `backend/` | Servidor Express, rotas, controladores e persistência no MongoDB |

## Comandos do backend

Execute os comandos abaixo dentro de `backend/`.

| Comando | Uso |
| --- | --- |
| `npm start` | Inicia a API |
| `npm run dev` | Inicia a API e reinicia o processo quando o código muda |
| `npm run verificar` | Mostra coleções, contagens e exemplos de documentos no MongoDB |
| `npm run migrar` | Importa dados da origem Supabase legada em uma migração pontual |

## Licença

[MIT](LICENSE)
