const { ObjectId } = require("mongodb");
const bcrypt = require("bcrypt");

const usuarioDAO = require("../models/usuarioDAO");

// Preserva o formato de lista, limitado à conta da sessão.
async function listar(req, res) {
    try {
        const usuario = await usuarioDAO.buscarPorId(req.usuarioId);

        return res.status(200).json(
            usuario ? [formatarUsuario(usuario)] : []
        );

    } catch (erro) {
        console.error("Erro ao listar usuários:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível listar os usuários."
        });
    }
}

// Busca um usuário pelo ID
async function buscarPorId(req, res) {
    try {
        const { id } = req.params;

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "ID do usuário inválido."
            });
        }

        const usuario = await usuarioDAO.buscarPorId(id);

        if (!usuario) {
            return res.status(404).json({
                success: false,
                message: "Usuário não encontrado."
            });
        }

        return res.status(200).json({
            success: true,
            usuario: formatarUsuario(usuario)
        });

    } catch (erro) {
        console.error("Erro ao buscar usuário:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível buscar o usuário."
        });
    }
}

// Cadastra um novo usuário
async function cadastrar(req, res) {
    try {
        const { nome, email, username, senha } = req.body || {};

        // Validação dos campos obrigatórios
        if (![nome, email, username, senha].every(campo => typeof campo === "string" && campo.trim())) {
            return res.status(400).json({
                success: false,
                message: "Preencha todos os campos obrigatórios."
            });
        }

        const emailCadastro = email.trim();
        if (emailCadastro.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailCadastro)) {
            return res.status(400).json({
                success: false,
                message: "Informe um e-mail válido."
            });
        }

        // O bcrypt considera até 72 bytes da senha.
        if (Buffer.byteLength(senha, "utf8") > 72) {
            return res.status(400).json({
                success: false,
                message: "A senha deve ter até 72 bytes."
            });
        }

        // Verifica se o nome de usuário já está cadastrado
        const nomeUsuario = username.trim();
        const usuarioExistente = await usuarioDAO.buscarPorUsuario(nomeUsuario);

        if (usuarioExistente) {
            return res.status(409).json({
                success: false,
                message: "Este nome de usuário já está cadastrado."
            });
        }

        const novoUsuario = {
            nome: nome.trim(),
            email: emailCadastro,
            username: nomeUsuario,
            senha: await bcrypt.hash(senha, 10)
        };

        const usuarioSalvo = await usuarioDAO.cadastrar(novoUsuario);

        return res.status(201).json({
            success: true,
            message: "Usuário cadastrado com sucesso!",
            usuario: formatarUsuario(usuarioSalvo)
        });

    } catch (erro) {
        // O índice também impede duplicatas entre requisições simultâneas.
        if (erro.code === 11000 && erro.keyPattern?.username) {
            return res.status(409).json({
                success: false,
                message: "Este nome de usuário já está cadastrado."
            });
        }

        console.error("Erro ao cadastrar usuário:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível cadastrar o usuário."
        });
    }
}

// Atualiza os dados de um usuário
async function atualizar(req, res) {
    try {
        const { id } = req.params;
        const { username, senha } = req.body;

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "ID do usuário inválido."
            });
        }

        // Verifica se o usuário existe
        const usuarioAntigo = await usuarioDAO.buscarPorId(id);

        if (!usuarioAntigo) {
            return res.status(404).json({
                success: false,
                message: "Usuário não encontrado."
            });
        }

        // Validação dos campos enviados
        if (
            username !== undefined && !username?.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "O nome de usuário não pode ficar vazio."
            });
        }

        if (
            senha !== undefined &&
            (senha === null || !String(senha).trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "A senha não pode ficar vazia."
            });
        }

        // Verifica se existe alguma informação para atualizar
        if (username === undefined && senha === undefined) {
            return res.status(400).json({
                success: false,
                message: "Informe pelo menos um campo para atualizar."
            });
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
                return res.status(409).json({
                    success: false,
                    message: `O usuário ${username} já está cadastrado.`
                });
            }
        }

        // Monta o objeto com os dados atualizados
        const dadosAtualizados = {};

        if (username !== undefined) {
            dadosAtualizados.username = username.trim();
        }

        if (senha !== undefined) {
            dadosAtualizados.senha = await bcrypt.hash(
                String(senha),
                10
            );
        }

        const resultado = await usuarioDAO.atualizar(
            id,
            dadosAtualizados
        );

        if (resultado.matchedCount === 0) {
            return res.status(404).json({
                success: false,
                message: "Usuário não encontrado."
            });
        }

        const usuarioAtualizado = await usuarioDAO.buscarPorId(id);

        return res.status(200).json({
            success: true,
            message: "Usuário atualizado com sucesso!",
            usuario: formatarUsuario(usuarioAtualizado)
        });

    } catch (erro) {
        if (erro.code === 11000 && erro.keyPattern?.username) {
            return res.status(409).json({
                success: false,
                message: "Este nome de usuário já está cadastrado."
            });
        }

        console.error("Erro ao atualizar usuário:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível atualizar o usuário."
        });
    }
}

// Remove um usuário cadastrado
async function remover(req, res) {
    try {
        const { id } = req.params;

        // Validação do ID
        if (!ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: "ID do usuário inválido."
            });
        }

        // Verifica se o usuário existe
        const usuarioExistente = await usuarioDAO.buscarPorId(id);

        if (!usuarioExistente) {
            return res.status(404).json({
                success: false,
                message: "Usuário não encontrado."
            });
        }

        const resultado = await usuarioDAO.remover(id);

        if (resultado.deletedCount === 0) {
            return res.status(404).json({
                success: false,
                message: "Usuário não encontrado."
            });
        }

        return res.status(200).json({
            success: true,
            message: "Usuário removido com sucesso!"
        });

    } catch (erro) {
        console.error("Erro ao remover usuário:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível remover o usuário."
        });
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
