const { getDB } = require("../config/database");

async function prepararColecoes() {
    const db = getDB();
    await Promise.all([
        db.collection("relatorioLotes").createIndex(
            { usuario_id: 1, finalidade: 1, chave: 1 }, { unique: true }
        ),
        db.collection("relatorioRegistros").createIndex(
            { usuario_id: 1, tipo: 1, alvo_id: 1, data: 1 }, { unique: true }
        ),
        db.collection("historicoBois").createIndex({ boi_id: 1, data_alteracao: 1 })
    ]);
}

function listarLotes(usuarioId, finalidade) {
    const filtro = { usuario_id: usuarioId };
    if (finalidade) filtro.finalidade = finalidade;
    return getDB().collection("relatorioLotes").find(filtro).sort({ nome: 1 }).toArray();
}

function buscarLote(id, usuarioId, session) {
    return getDB().collection("relatorioLotes").findOne({ _id: id, usuario_id: usuarioId }, { session });
}

async function salvarLote(usuarioId, id, dados) {
    const { finalidade, dieta, meta } = dados;
    const lotes = getDB().collection("relatorioLotes");
    if (id) {
        const resultado = await lotes.updateOne({ _id: id, usuario_id: usuarioId, finalidade }, { $set: { dieta, meta } });
        return resultado.matchedCount ? "salvo" : "inexistente";
    }

    try {
        await lotes.insertOne({ usuario_id: usuarioId, ...dados });
        return "salvo";
    } catch (erro) {
        if (erro.code === 11000) return "duplicado";
        throw erro;
    }
}

async function salvarRegistro(usuarioId, dados, session) {
    const { tipo, alvo_id, data, ...campos } = dados;
    const filtro = { usuario_id: usuarioId, tipo, alvo_id, data };
    await getDB().collection("relatorioRegistros").updateOne(filtro, { $set: campos }, { upsert: true, session });
}

function listarRegistros(usuarioId, animais, lotes, inicio, fim, tipo) {
    return getDB().collection("relatorioRegistros").find({
        usuario_id: usuarioId,
        data: { $gte: inicio, $lte: fim },
        $or: [
            { tipo: { $in: [tipo, "trato_animal"] }, alvo_id: { $in: animais } },
            { tipo: "trato_lote", alvo_id: { $in: lotes } }
        ]
    }).sort({ data: 1 }).toArray();
}

function listarMedicoes(usuarioId, ids, inicio, fim) {
    return getDB().collection("relatorioRegistros").find({
        usuario_id: usuarioId,
        alvo_id: { $in: ids },
        tipo: { $in: ["leite", "reprodutor"] },
        data: { $gte: inicio, $lte: fim }
    }, { projection: { _id: 0, alvo_id: 1, tipo: 1, data: 1, valor: 1 } }).toArray();
}

module.exports = { prepararColecoes, listarLotes, buscarLote, salvarLote, salvarRegistro, listarRegistros, listarMedicoes };
