const { getDB } = require("../config/database");

async function prepararColecao() {
    await getDB().collection("sessoes").createIndex(
        { expira_em: 1 },
        { expireAfterSeconds: 0 }
    );
}

async function cadastrar(tokenHash, usuarioId, expiraEm, versaoCredenciais) {
    await getDB().collection("sessoes").insertOne({
        _id: tokenHash,
        usuario_id: usuarioId,
        expira_em: expiraEm,
        versao_credenciais: versaoCredenciais
    });
}

async function buscarAtiva(tokenHash) {
    return getDB().collection("sessoes").findOne({
        _id: tokenHash,
        expira_em: { $gt: new Date() }
    });
}

async function remover(tokenHash) {
    await getDB().collection("sessoes").deleteOne({ _id: tokenHash });
}

module.exports = { prepararColecao, cadastrar, buscarAtiva, remover };
