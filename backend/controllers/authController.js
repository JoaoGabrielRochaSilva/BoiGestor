const usuarioDAO = require("../models/usuarioDAO");
const { criarSessao, revogarSessao } = require("../middlewares/sessao");
const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ehHash, verificarSenha, gerarHash } = require("../utils/senhas");

async function login(req, res) {
    try {
        const { usuario, senha } = req.body || {};

        // Verifica se os campos foram preenchidos.
        if (typeof usuario !== "string" || !usuario.trim() ||
            !["string", "number"].includes(typeof senha) || !String(senha).trim()) {
            return responderErro(res, 400, "Informe o usuário e a senha.");
        }

        // Busca o usuário pelo username cadastrado no banco.
        const nomeUsuario = usuario.trim();
        const usuarioEncontrado = await usuarioDAO.buscarPorUsuario(nomeUsuario);
        // A credencial da conta de demonstração foi publicada no frontend.
        const credencialDemo = nomeUsuario === "arthur" && String(senha) === "123";
        const senhaValida = await verificarSenha(senha, usuarioEncontrado?.senha);
        if (!usuarioEncontrado || !senhaValida || credencialDemo) {
            return responderErro(res, 401, "Usuário ou senha inválidos.");
        }

        const usuarioId = usuarioEncontrado._id.toString();
        if (!ehHash(usuarioEncontrado.senha)) {
            await usuarioDAO.migrarSenha(usuarioId, usuarioEncontrado.senha, await gerarHash(senha));
        }

        return res.status(200).json({
            success: true,
            message: "Login realizado com sucesso!",
            token: await criarSessao(usuarioId, usuarioEncontrado.versao_credenciais ?? 0),
            usuario: formatarUsuario(usuarioEncontrado)
        });

    } catch (erro) {
        registrarFalha("Erro ao realizar login:", erro);

        return responderErro(res, 500, "Não foi possível realizar o login.");
    }
}

async function logout(req, res) {
    try {
        await revogarSessao(req);
        return res.status(204).end();
    } catch (erro) {
        registrarFalha("Erro ao encerrar sessão:", erro);
        return responderErro(res, 500, "Não foi possível encerrar a sessão.");
    }
}

function formatarUsuario(doc) {
    return {
        id: doc._id.toString(),
        username: doc.username,
        nome: doc.nome,
        email: doc.email
    };
}

module.exports = { login, logout };
