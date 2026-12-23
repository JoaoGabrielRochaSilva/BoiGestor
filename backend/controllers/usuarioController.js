const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");
const { erroSenhaNova, verificarSenha, gerarHash } = require("../utils/senhas");

const usuarioDAO = require("../models/usuarioDAO");

const mensagemEmailDuplicado = "Este e-mail já está cadastrado.";

// Preserva o formato de lista, limitado à conta da sessão.
async function listar(req, res) {
    try {
        const usuario = await usuarioDAO.buscarPorId(req.usuarioId);

        return res.status(200).json(
            usuario ? [formatarUsuario(usuario)] : []
        );

    } catch (erro) {
        registrarFalha("Erro ao listar usuários:", erro);

        return responderErro(res, 500, "Não foi possível listar os usuários.");
    }
}

// Busca um usuário pelo ID
async function buscarPorId(req, res) {
    try {
        const { id } = req.params;

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return responderErro(res, 400, "ID do usuário inválido.");
        }

        const usuario = await usuarioDAO.buscarPorId(id);

        if (!usuario) {
            return responderErro(res, 404, "Usuário não encontrado.");
        }

        return res.status(200).json({
            success: true,
            usuario: formatarUsuario(usuario)
        });

    } catch (erro) {
        registrarFalha("Erro ao buscar usuário:", erro);

        return responderErro(res, 500, "Não foi possível buscar o usuário.");
    }
}

// Cadastra um novo usuário
async function cadastrar(req, res) {
    try {
        const { nome, email, username, senha } = req.body || {};

        // Validação dos campos obrigatórios
        if (![nome, email, username, senha].every(campo => typeof campo === "string" && campo.trim())) {
            return responderErro(res, 400, "Preencha todos os campos obrigatórios.");
        }

        const emailCadastro = email.trim();
        if (emailCadastro.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCadastro)) {
            return responderErro(res, 400, "Informe um e-mail válido.");
        }

        const erroSenha = erroSenhaNova(senha);
        if (erroSenha) return responderErro(res, 400, erroSenha);

        // Verifica se o nome de usuário já está cadastrado
        const nomeUsuario = username.trim();
        const usuarioExistente = await usuarioDAO.buscarPorUsuario(nomeUsuario);

        if (usuarioExistente) {
            return responderErro(res, 409, "Este nome de usuário já está cadastrado.");
        }

        if (await usuarioDAO.existeEmail(emailCadastro)) {
            return responderErro(res, 409, mensagemEmailDuplicado);
        }

        const novoUsuario = {
            nome: nome.trim(),
            email: emailCadastro,
            username: nomeUsuario,
            senha: await gerarHash(senha)
        };

        const usuarioSalvo = await usuarioDAO.cadastrar(novoUsuario);

        return res.status(201).json({
            success: true,
            message: "Usuário cadastrado com sucesso!",
            usuario: formatarUsuario(usuarioSalvo)
        });

    } catch (erro) {
        // Os índices também impedem duplicatas entre requisições simultâneas.
        if (erro.code === 11000) {
            if (erro.keyPattern?.username) {
                return responderErro(res, 409, "Este nome de usuário já está cadastrado.");
            }
            if (erro.keyPattern?.email) {
                return responderErro(res, 409, mensagemEmailDuplicado);
            }
        }

        registrarFalha("Erro ao cadastrar usuário:", erro);

        return responderErro(res, 500, "Não foi possível cadastrar o usuário.");
    }
}

// Atualiza os dados de um usuário
async function atualizar(req, res) {
    try {
        const { id } = req.params;
        const { username, senha, senha_atual } = req.body || {};

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return responderErro(res, 400, "ID do usuário inválido.");
        }

        // Verifica se o usuário existe
        const usuarioAntigo = await usuarioDAO.buscarPorId(id);

        if (!usuarioAntigo) {
            return responderErro(res, 404, "Usuário não encontrado.");
        }

        // Validação dos campos enviados
        if (username !== undefined && (typeof username !== "string" || !username.trim())) {
            return responderErro(res, 400, "O nome de usuário não pode ficar vazio.");
        }

        const erroSenha = senha === undefined ? null : erroSenhaNova(senha);
        if (erroSenha) return responderErro(res, 400, erroSenha);

        // Verifica se existe alguma informação para atualizar
        if (username === undefined && senha === undefined) {
            return responderErro(res, 400, "Informe pelo menos um campo para atualizar.");
        }

        if (!await verificarSenha(senha_atual, usuarioAntigo.senha)) {
            return responderErro(res, 403, "Confirme a senha atual para alterar as credenciais.");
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
                return responderErro(res, 409, "Este nome de usuário já está cadastrado.");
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
            req.versaoCredenciais
        );

        if (resultado.matchedCount === 0) {
            return responderErro(res, 409, "As credenciais foram alteradas. Entre novamente na sua conta.");
        }

        const usuarioAtualizado = await usuarioDAO.buscarPorId(id);

        return res.status(200).json({
            success: true,
            message: "Usuário atualizado com sucesso!",
            usuario: formatarUsuario(usuarioAtualizado)
        });

    } catch (erro) {
        if (erro.code === 11000 && erro.keyPattern?.username) {
            return responderErro(res, 409, "Este nome de usuário já está cadastrado.");
        }

        registrarFalha("Erro ao atualizar usuário:", erro);

        return responderErro(res, 500, "Não foi possível atualizar o usuário.");
    }
}

// Remove um usuário cadastrado
async function remover(req, res) {
    try {
        const { id } = req.params;

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return responderErro(res, 400, "ID do usuário inválido.");
        }

        // Verifica se o usuário existe
        const usuarioExistente = await usuarioDAO.buscarPorId(id);

        if (!usuarioExistente) {
            return responderErro(res, 404, "Usuário não encontrado.");
        }

        if (!await verificarSenha(req.body?.senha_atual, usuarioExistente.senha)) {
            return responderErro(res, 403, "Confirme a senha atual para remover a conta.");
        }

        const resultado = await usuarioDAO.remover(id, usuarioExistente.senha, req.versaoCredenciais);

        if (resultado.deletedCount === 0) {
            return responderErro(res, 409, "As credenciais foram alteradas. Entre novamente na sua conta.");
        }

        return res.status(200).json({
            success: true,
            message: "Usuário removido com sucesso!"
        });

    } catch (erro) {
        registrarFalha("Erro ao remover usuário:", erro);

        return responderErro(res, 500, "Não foi possível remover o usuário.");
    }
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
    remover
};
