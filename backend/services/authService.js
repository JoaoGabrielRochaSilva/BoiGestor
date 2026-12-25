const usuarioDAO = require("../models/usuarioDAO");
const { criarSessao } = require("./sessaoService");
const { formatarUsuario } = require("./usuarioService");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { ehHash, verificarSenha, gerarHash } = require("../utils/senhas");

async function login(corpo) {
    const { usuario, senha } = corpo || {};

    // Verifica se os campos foram preenchidos.
    if (typeof usuario !== "string" || !usuario.trim() ||
        !["string", "number"].includes(typeof senha) || !String(senha).trim()) {
        throw new ErroAplicacao(400, "Informe o usuário e a senha.");
    }

    // Busca o usuário pelo username cadastrado no banco.
    const nomeUsuario = usuario.trim();
    const usuarioEncontrado = await usuarioDAO.buscarPorUsuario(nomeUsuario);
    // A credencial da conta de demonstração foi publicada no frontend.
    const credencialDemo = nomeUsuario === "arthur" && String(senha) === "123";
    const senhaValida = await verificarSenha(senha, usuarioEncontrado?.senha);
    if (!usuarioEncontrado || !senhaValida || credencialDemo) {
        throw new ErroAplicacao(401, "Usuário ou senha inválidos.");
    }

    const usuarioId = usuarioEncontrado._id.toString();
    if (!ehHash(usuarioEncontrado.senha)) {
        await usuarioDAO.migrarSenha(usuarioId, usuarioEncontrado.senha, await gerarHash(senha));
    }

    return {
        success: true,
        message: "Login realizado com sucesso!",
        token: await criarSessao(usuarioId, usuarioEncontrado.versao_credenciais ?? 0),
        usuario: formatarUsuario(usuarioEncontrado)
    };
}

module.exports = { login };
