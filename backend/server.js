require("dotenv").config();

const express = require("express");
const { configurarSeguranca } = require("./middlewares/seguranca");
const { registrarFalha, rotaNaoEncontrada, tratarErroHttp } = require("./middlewares/erros");

const { conectarBanco } = require("./config/database");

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

app.set("query parser", "simple");
configurarSeguranca(app);

app.use(express.json());

app.get("/", (req, res) => {
    res.send(
        "Servidor Boi Gestor rodando! Abra o index.html/login.html pelo Live Server para utilizar o sistema."
    );
});

app.use("/api/bois", boiRoutes);
app.use("/api/usuarios", usuarioRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/historico", historicoRoutes);
app.use("/api/vacinacao", vacinacaoRoutes);
app.use("/api/relatorios", relatorioRoutes);

app.use(rotaNaoEncontrada);
app.use(tratarErroHttp);

// Só aceite requisições depois que o banco e os índices de todas as coleções estiverem prontos.
async function iniciarServidor() {
    try {
        await conectarBanco();
        await Promise.all([
            usuarioDAO.prepararColecao(),
            vacinacaoDAO.prepararColecoes(),
            relatorioDAO.prepararColecoes(),
            lactacaoDAO.prepararColecao(),
            matrizDAO.prepararColecao(),
            require("./models/exclusaoArquivadoDAO").prepararColecao(),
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
