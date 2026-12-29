/*
    Servidor Backend do Boi Gestor

    Responsável por configurar o Express, conectar ao MongoDB
    e disponibilizar as rotas da API.
*/

// Carrega as variáveis do arquivo .env.
require("dotenv").config();

const express = require("express");
const { configurarSeguranca } = require("./middlewares/seguranca");
const { registrarFalha, rotaNaoEncontrada, tratarErroHttp } = require("./middlewares/erros");

const { conectarBanco } = require("./config/database");

// Importação das rotas.
const boiRoutes = require("./routes/boiRoutes");
const usuarioRoutes = require("./routes/usuarioRoutes");
const authRoutes = require("./routes/authRoutes");
const historicoRoutes = require("./routes/historicoRoutes");
const vacinacaoRoutes = require("./routes/vacinacaoRoutes");
const relatorioRoutes = require("./routes/relatorioRoutes");
const relatorioDAO = require("./models/relatorioDAO");
const geneticaDAO = require("./models/geneticaDAO");
const lactacaoDAO = require("./models/lactacaoDAO");
const matrizDAO = require("./models/matrizDAO");
const usuarioDAO = require("./models/usuarioDAO");
const vacinacaoDAO = require("./models/vacinacaoDAO");
const sessaoDAO = require("./models/sessaoDAO");

const app = express();
const PORT = process.env.PORT || 3000;

// Configurações do Express.

app.set("query parser", "simple");
configurarSeguranca(app);

// Permite receber dados no formato JSON.
app.use(express.json());


// Rota inicial para verificar se o servidor está funcionando.
app.get("/", (req, res) => {
    res.send(
        "Servidor Boi Gestor rodando! Abra o index.html/login.html pelo Live Server para utilizar o sistema."
    );
});


// Registro das rotas da API.

// Rotas dos animais.
app.use("/api/bois", boiRoutes);

// Rotas dos usuários.
app.use("/api/usuarios", usuarioRoutes);

// Rotas de autenticação.
app.use("/api/auth", authRoutes);

// Rotas do histórico.
app.use("/api/historico", historicoRoutes);
app.use("/api/vacinacao", vacinacaoRoutes);
app.use("/api/relatorios", relatorioRoutes);

app.use(rotaNaoEncontrada);
app.use(tratarErroHttp);

// Conecta ao MongoDB antes de iniciar o servidor.
async function iniciarServidor() {
    try {
        await conectarBanco();
        await Promise.all([
            usuarioDAO.prepararColecao(),
            vacinacaoDAO.prepararColecoes(),
            relatorioDAO.prepararColecoes(),
            lactacaoDAO.prepararColecao(),
            matrizDAO.prepararColecao(),
            geneticaDAO.prepararColecao(),
            sessaoDAO.prepararColecao()
        ]);

        app.listen(PORT, () => {
            console.log(`Servidor rodando em http://localhost:${PORT}`);
        });

    } catch (erro) {
        registrarFalha("Erro ao iniciar o servidor", erro);
        process.exit(1);
    }
}

if (require.main === module) iniciarServidor();

module.exports = app;
