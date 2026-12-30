const usuarioService = require("../services/usuarioService");
const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ErroAplicacao } = require("../utils/ErroAplicacao");

function responder(acao, status, mensagem) {
    return async (req, res, next) => {
        try {
            return res.status(status).json(await acao(req));
        } catch (erro) {
            if (erro instanceof ErroAplicacao) return next(erro);
            registrarFalha(mensagem, erro);
            return responderErro(res, 500, mensagem);
        }
    };
}

module.exports = {
    listar: responder(
        req => usuarioService.listar(req.usuarioId),
        200, "Não foi possível listar os usuários."
    ),
    buscarPorId: responder(
        req => usuarioService.buscarPorId(req.params.id),
        200, "Não foi possível buscar o usuário."
    ),
    cadastrar: responder(
        req => usuarioService.cadastrar(req.body),
        201, "Não foi possível cadastrar o usuário."
    ),
    atualizar: responder(
        req => usuarioService.atualizar(req.params.id, req.body, req.versaoCredenciais),
        200, "Não foi possível atualizar o usuário."
    ),
    remover: responder(
        req => usuarioService.remover(req.params.id, req.body, req.versaoCredenciais),
        200, "Não foi possível remover o usuário."
    )
};
