const { createHash, randomBytes } = require("node:crypto");
const sessaoDAO = require("../models/sessaoDAO");
const usuarioDAO = require("../models/usuarioDAO");
const { responderErro, registrarFalha } = require("./erros");

const duracaoSessao = 24 * 60 * 60 * 1000;

function calcularHash(token) {
    return createHash("sha256").update(token).digest("hex");
}

function lerToken(req) {
    return req.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
}

async function criarSessao(usuarioId, versaoCredenciais) {
    const token = randomBytes(32).toString("hex");
    const expiraEm = new Date(Date.now() + duracaoSessao);

    await sessaoDAO.cadastrar(calcularHash(token), usuarioId, expiraEm, versaoCredenciais);
    return token;
}

async function revogarSessao(req) {
    const token = lerToken(req);
    if (token) await sessaoDAO.remover(calcularHash(token));
}

async function exigirSessao(req, res, next) {
    const token = lerToken(req);

    if (token) {
        try {
            const sessao = await sessaoDAO.buscarAtiva(calcularHash(token));
            if (sessao && await usuarioDAO.existe(sessao.usuario_id, sessao.versao_credenciais ?? 0)) {
                req.usuarioId = sessao.usuario_id;
                req.versaoCredenciais = sessao.versao_credenciais ?? 0;
                return next();
            }
        } catch (erro) {
            registrarFalha("Erro ao verificar a sessão:", erro);
            return responderErro(res, 500, "Não foi possível validar a sessão.");
        }
    }

    return responderErro(res, 401, "Entre novamente na sua conta para continuar.");
}

function exigirPropriaConta(req, res, next) {
    if (req.params.id.toLowerCase() === req.usuarioId) return next();
    return responderErro(res, 403, "Você só pode acessar a sua própria conta.");
}

module.exports = { criarSessao, revogarSessao, exigirSessao, exigirPropriaConta };
