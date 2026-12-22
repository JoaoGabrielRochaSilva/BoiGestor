const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");

async function prepararColecao() {
    await getDB().collection("usuarios").createIndex(
        { username: 1 },
        { unique: true, partialFilterExpression: { username: { $type: "string" } } }
    );
}

// Confirma que a conta da sessão continua cadastrada, sem carregar dados do perfil.
async function existe(id) {
    const conta = await getDB().collection("usuarios")
        .findOne({ _id: new ObjectId(id) }, { projection: { _id: 1 } });
    return Boolean(conta);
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
async function atualizar(id, dados) {
    const db = getDB();

    const resultado = await db.collection("usuarios")
        .updateOne(
            { _id: new ObjectId(id) },
            { $set: dados }
        );

    return resultado;
}

// Remove um usuário
async function remover(id) {
    const db = getDB();

    const resultado = await db.collection("usuarios")
        .deleteOne({ _id: new ObjectId(id) });

    return resultado;
}

module.exports = {
    prepararColecao,
    existe,
    buscarPorId,
    buscarPorUsuario,
    cadastrar,
    atualizar,
    remover
};
