const { ErroAplicacao } = require("../utils/ErroAplicacao");

function responderErro(res, status, message, campo) {
    return res.status(status).json({ success: false, message, ...(campo && { campo }) });
}

function registrarFalha(operacao, erro) {
    // Erros do driver e do parser podem carregar documentos ou campos enviados pelo usuário.
    console.error(operacao, { tipo: erro?.name, codigo: erro?.code });
}

function rotaNaoEncontrada(req, res) {
    return responderErro(res, 404, "Esta operação não está disponível na API.");
}

function tratarErroHttp(erro, req, res, next) {
    if (res.headersSent) return next(erro);

    if (erro instanceof ErroAplicacao) {
        return responderErro(res, erro.status, erro.message, erro.campo);
    }

    if (erro.type === "entity.too.large") {
        return responderErro(res, 413, "O corpo da requisição excede o tamanho permitido.");
    }

    if (erro.status === 415) {
        return responderErro(res, 415, "A codificação da requisição não é suportada.");
    }

    if (erro.status === 400) {
        const mensagem = erro.type === "entity.parse.failed"
            ? "Envie um JSON válido no corpo da requisição."
            : "A requisição é inválida.";
        return responderErro(res, 400, mensagem);
    }

    registrarFalha("Erro ao processar requisição", erro);
    return responderErro(res, 500, "Não foi possível concluir a operação.");
}

function executarAcao(acao) {
    return async (req, res, next) => {
        try {
            await acao(req, res);
        } catch (erro) {
            next(erro);
        }
    };
}

module.exports = { responderErro, registrarFalha, rotaNaoEncontrada, tratarErroHttp, executarAcao };
