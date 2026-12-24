const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");

const collationEmail = { locale: "en", strength: 2 };
const filtroEmailCadastrado = { $type: "string", $gt: "" };

async function prepararColecao() {
    const usuarios = getDB().collection("usuarios");

    await usuarios.createIndex(
        { username: 1 },
        { unique: true, partialFilterExpression: { username: { $type: "string" } } }
    );

    // Contas antigas sem e-mail ficam fora do índice.
    await usuarios.createIndex(
        { email: 1 },
        {
            name: "email_unico",
            unique: true,
            collation: collationEmail,
            partialFilterExpression: { email: filtroEmailCadastrado }
        }
    );
}

// Confirma que a conta da sessão continua cadastrada, sem carregar dados do perfil.
async function existe(id, versao) {
    const conta = await getDB().collection("usuarios")
        .findOne({ _id: new ObjectId(id) }, { projection: { versao_credenciais: 1 } });
    return Boolean(conta) && (conta.versao_credenciais ?? 0) === versao;
}

// Serializa somente alterações que disputam identificações no mesmo rebanho.
function reservarEdicaoDoRebanho(id, session) {
    return getDB().collection("usuarios").updateOne(
        { _id: new ObjectId(id) },
        { $inc: { revisao_rebanho: 1 } },
        { session }
    );
}

// Busca um usuário pelo ID
async function buscarPorId(id) {
    const db = getDB();

    const usuario = await db.collection("usuarios")
        .findOne({ _id: new ObjectId(id) });

    return usuario;
}

// Busca um usuário pelo nome de usuário
async function buscarPorUsuario(usuario) {
    const db = getDB();

    const usuarioEncontrado = await db.collection("usuarios")
        .findOne({ username: usuario });

    return usuarioEncontrado;
}

async function existeEmail(email) {
    const cadastro = await getDB().collection("usuarios").findOne(
        { email: { ...filtroEmailCadastrado, $eq: email } },
        { collation: collationEmail, projection: { _id: 1 } }
    );
    return Boolean(cadastro);
}

// Cadastra um novo usuário
async function cadastrar(dados) {
    const db = getDB();

    const resultado = await db.collection("usuarios")
        .insertOne(dados);

    return {
        _id: resultado.insertedId,
        ...dados
    };
}

// Atualiza os dados de um usuário
async function atualizar(id, dados, senhaAnterior, versao) {
    const db = getDB();

    const resultado = await db.collection("usuarios")
        .updateOne(
            { _id: new ObjectId(id), senha: senhaAnterior, ...filtroVersao(versao) },
            { $set: dados, $inc: { versao_credenciais: 1 } }
        );

    return resultado;
}

// Remove um usuário
async function remover(id, senhaAnterior, versao) {
    const db = getDB();

    const resultado = await db.collection("usuarios")
        .deleteOne({ _id: new ObjectId(id), senha: senhaAnterior, ...filtroVersao(versao) });

    return resultado;
}

async function migrarSenha(id, senhaAnterior, hash) {
    return getDB().collection("usuarios").updateOne(
        { _id: new ObjectId(id), senha: senhaAnterior },
        { $set: { senha: hash } }
    );
}

function filtroVersao(versao) {
    return {
        versao_credenciais: versao === 0 ? { $in: [null, 0] } : versao
    };
}

module.exports = {
    prepararColecao,
    existe,
    reservarEdicaoDoRebanho,
    buscarPorId,
    buscarPorUsuario,
    existeEmail,
    cadastrar,
    atualizar,
    remover,
    migrarSenha
};
