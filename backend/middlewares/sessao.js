const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const usuarioDAO = require("../models/usuarioDAO");

const segredo = process.env.SESSAO_SEGREDO || randomBytes(32);
const duracaoSessao = 24 * 60 * 60 * 1000;

// Assina os dados da sessão para vincular as requisições ao usuário autenticado.
function assinar(dados) {
    return createHmac("sha256", segredo).update(dados).digest();
}

// Emite a sessão depois que o controlador de login valida a senha.
function criarSessao(usuarioId) {
    const dados = `${usuarioId}.${Date.now() + duracaoSessao}`;
    return `${dados}.${assinar(dados).toString("hex")}`;
}

// Identifica o proprietário dos registros a partir da sessão enviada no cabeçalho.
async function exigirSessao(req, res, next) {
    const token = req.get("Authorization")?.match(/^Bearer ([a-f0-9]{24})\.(\d{13})\.([a-f0-9]{64})$/);

    if (token) {
        const [, usuarioId, validade, assinatura] = token;
        const esperada = assinar(`${usuarioId}.${validade}`);

        if (Number(validade) > Date.now() && timingSafeEqual(esperada, Buffer.from(assinatura, "hex"))) {
            try {
                if (await usuarioDAO.existe(usuarioId)) {
                    req.usuarioId = usuarioId;
                    return next();
                }
            } catch (erro) {
                console.error("Erro ao verificar a conta da sessão:", erro);
                return res.status(500).json({ success: false, message: "Não foi possível validar a sessão." });
            }
        }
    }

    return res.status(401).json({
        success: false,
        message: "Entre novamente na sua conta para continuar."
    });
}

// Restringe o acesso às rotas de perfil do próprio usuário autenticado.
function exigirPropriaConta(req, res, next) {
    if (req.params.id.toLowerCase() === req.usuarioId) return next();
    return res.status(403).json({ success: false, message: "Você só pode acessar a sua própria conta." });
}

module.exports = { criarSessao, exigirSessao, exigirPropriaConta };
