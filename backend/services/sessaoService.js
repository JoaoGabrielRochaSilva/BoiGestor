const { createHash, randomBytes } = require("node:crypto");
const sessaoDAO = require("../models/sessaoDAO");
const usuarioDAO = require("../models/usuarioDAO");

const duracaoSessao = 24 * 60 * 60 * 1000;

function calcularHash(token) {
    return createHash("sha256").update(token).digest("hex");
}

async function criarSessao(usuarioId, versaoCredenciais) {
    const token = randomBytes(32).toString("hex");
    const expiraEm = new Date(Date.now() + duracaoSessao);

    await sessaoDAO.cadastrar(calcularHash(token), usuarioId, expiraEm, versaoCredenciais);
    return token;
}

async function revogarSessao(token) {
    if (token) await sessaoDAO.remover(calcularHash(token));
}

async function buscarSessao(token) {
    const sessao = await sessaoDAO.buscarAtiva(calcularHash(token));
    if (!sessao || !await usuarioDAO.existe(sessao.usuario_id, sessao.versao_credenciais ?? 0)) return null;
    return sessao;
}

module.exports = { criarSessao, revogarSessao, buscarSessao };
