const authService = require("../services/authService");
const { revogarSessao } = require("../services/sessaoService");
const { lerToken } = require("../middlewares/sessao");
const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ErroAplicacao } = require("../utils/ErroAplicacao");

async function login(req, res, next) {
    try {
        return res.status(200).json(await authService.login(req.body));
    } catch (erro) {
        if (erro instanceof ErroAplicacao) return next(erro);
        registrarFalha("Erro ao realizar login:", erro);

        return responderErro(res, 500, "Não foi possível realizar o login.");
    }
}

async function logout(req, res) {
    try {
        await revogarSessao(lerToken(req));
        return res.status(204).end();
    } catch (erro) {
        registrarFalha("Erro ao encerrar sessão:", erro);
        return responderErro(res, 500, "Não foi possível encerrar a sessão.");
    }
}

module.exports = { login, logout };
