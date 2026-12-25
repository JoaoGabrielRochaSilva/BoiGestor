const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { ObjectId } = require("mongodb");
const { erroSenhaNova, verificarSenha, gerarHash } = require("../utils/senhas");

const usuarioDAO = require("../models/usuarioDAO");

const mensagemEmailDuplicado = "Este e-mail já está cadastrado.";

// Preserva o formato de lista, limitado à conta da sessão.
async function listar(usuarioId) {
    const usuario = await usuarioDAO.buscarPorId(usuarioId);

    return usuario ? [formatarUsuario(usuario)] : [];
}

// Busca um usuário pelo ID
async function buscarPorId(id) {
    // Validação do ID
    if (!ObjectId.isValid(id)) {
        throw new ErroAplicacao(400, "ID do usuário inválido.");
    }

    const usuario = await usuarioDAO.buscarPorId(id);

    if (!usuario) {
        throw new ErroAplicacao(404, "Usuário não encontrado.");
    }

    return {
        success: true,
        usuario: formatarUsuario(usuario)
    };
}

// Cadastra um novo usuário
async function cadastrar(corpo) {
    try {
        const { nome, email, username, senha } = corpo || {};

        // Validação dos campos obrigatórios
        if (![nome, email, username, senha].every(campo => typeof campo === "string" && campo.trim())) {
            throw new ErroAplicacao(400, "Preencha todos os campos obrigatórios.");
        }

        const emailCadastro = email.trim();
        if (emailCadastro.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCadastro)) {
            throw new ErroAplicacao(400, "Informe um e-mail válido.");
        }

        const erroSenha = erroSenhaNova(senha);
        if (erroSenha) throw new ErroAplicacao(400, erroSenha);

        // Verifica se o nome de usuário já está cadastrado
        const nomeUsuario = username.trim();
        const usuarioExistente = await usuarioDAO.buscarPorUsuario(nomeUsuario);

        if (usuarioExistente) {
            throw new ErroAplicacao(409, "Este nome de usuário já está cadastrado.");
        }

        if (await usuarioDAO.existeEmail(emailCadastro)) {
            throw new ErroAplicacao(409, mensagemEmailDuplicado);
        }

        const novoUsuario = {
            nome: nome.trim(),
            email: emailCadastro,
            username: nomeUsuario,
            senha: await gerarHash(senha)
        };

        const usuarioSalvo = await usuarioDAO.cadastrar(novoUsuario);

        return {
            success: true,
            message: "Usuário cadastrado com sucesso!",
            usuario: formatarUsuario(usuarioSalvo)
        };
    } catch (erro) {
        // Os índices também impedem duplicatas entre requisições simultâneas.
        if (erro.code === 11000) {
            if (erro.keyPattern?.username) {
                throw new ErroAplicacao(409, "Este nome de usuário já está cadastrado.");
            }
            if (erro.keyPattern?.email) {
                throw new ErroAplicacao(409, mensagemEmailDuplicado);
            }
        }

        throw erro;
    }
}

// Atualiza os dados de um usuário
async function atualizar(id, corpo, versaoCredenciais) {
    try {
        const { username, senha, senha_atual } = corpo || {};

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            throw new ErroAplicacao(400, "ID do usuário inválido.");
        }

        // Verifica se o usuário existe
        const usuarioAntigo = await usuarioDAO.buscarPorId(id);

        if (!usuarioAntigo) {
            throw new ErroAplicacao(404, "Usuário não encontrado.");
        }

        // Validação dos campos enviados
        if (username !== undefined && (typeof username !== "string" || !username.trim())) {
            throw new ErroAplicacao(400, "O nome de usuário não pode ficar vazio.");
        }

        const erroSenha = senha === undefined ? null : erroSenhaNova(senha);
        if (erroSenha) throw new ErroAplicacao(400, erroSenha);

        // Verifica se existe alguma informação para atualizar
        if (username === undefined && senha === undefined) {
            throw new ErroAplicacao(400, "Informe pelo menos um campo para atualizar.");
        }

        if (!await verificarSenha(senha_atual, usuarioAntigo.senha)) {
            throw new ErroAplicacao(403, "Confirme a senha atual para alterar as credenciais.");
        }

        // Verifica se o novo username já pertence a outro usuário
        if (
            username !== undefined &&
            username.trim() !== usuarioAntigo.username
        ) {
            const usuarioExistente = await usuarioDAO.buscarPorUsuario(
                username.trim()
            );

            if (
                usuarioExistente &&
                usuarioExistente._id.toString() !== id
            ) {
                throw new ErroAplicacao(409, "Este nome de usuário já está cadastrado.");
            }
        }

        // Monta o objeto com os dados atualizados
        const dadosAtualizados = {};

        if (username !== undefined) {
            dadosAtualizados.username = username.trim();
        }

        if (senha !== undefined) {
            dadosAtualizados.senha = await gerarHash(senha);
        }

        const resultado = await usuarioDAO.atualizar(
            id,
            dadosAtualizados,
            usuarioAntigo.senha,
            versaoCredenciais
        );

        if (resultado.matchedCount === 0) {
            throw new ErroAplicacao(409, "As credenciais foram alteradas. Entre novamente na sua conta.");
        }

        const usuarioAtualizado = await usuarioDAO.buscarPorId(id);

        return {
            success: true,
            message: "Usuário atualizado com sucesso!",
            usuario: formatarUsuario(usuarioAtualizado)
        };
    } catch (erro) {
        if (erro.code === 11000 && erro.keyPattern?.username) {
            throw new ErroAplicacao(409, "Este nome de usuário já está cadastrado.");
        }

        throw erro;
    }
}

// Remove um usuário cadastrado
async function remover(id, corpo, versaoCredenciais) {
    // Validação do ID
    if (!ObjectId.isValid(id)) {
        throw new ErroAplicacao(400, "ID do usuário inválido.");
    }

    // Verifica se o usuário existe
    const usuarioExistente = await usuarioDAO.buscarPorId(id);

    if (!usuarioExistente) {
        throw new ErroAplicacao(404, "Usuário não encontrado.");
    }

    if (!await verificarSenha(corpo?.senha_atual, usuarioExistente.senha)) {
        throw new ErroAplicacao(403, "Confirme a senha atual para remover a conta.");
    }

    const resultado = await usuarioDAO.remover(id, usuarioExistente.senha, versaoCredenciais);

    if (resultado.deletedCount === 0) {
        throw new ErroAplicacao(409, "As credenciais foram alteradas. Entre novamente na sua conta.");
    }

    return {
        success: true,
        message: "Usuário removido com sucesso!"
    };
}

// Formata o documento e impede o envio da senha
function formatarUsuario(doc) {
    if (!doc) return doc;

    return {
        id: doc._id.toString(),
        username: doc.username,
        nome: doc.nome,
        email: doc.email
    };
}

module.exports = {
    listar,
    buscarPorId,
    cadastrar,
    atualizar,
    remover,
    formatarUsuario
};
