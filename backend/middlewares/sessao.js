const { buscarSessao } = require("../services/sessaoService");
const { responderErro, registrarFalha } = require("./erros");

function lerToken(req) {
    return req.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
}

async function exigirSessao(req, res, next) {
    const token = lerToken(req);

    if (token) {
        try {
            const sessao = await buscarSessao(token);
            if (sessao) {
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

module.exports = { lerToken, exigirSessao, exigirPropriaConta };
