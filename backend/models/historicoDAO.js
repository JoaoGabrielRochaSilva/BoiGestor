const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");

async function registrar(dados, session) {
    const db = getDB();

    const resultado = await db.collection("historicoBois").insertOne(dados, { session });

    return {
        _id: resultado.insertedId,
        ...dados
    };
}

// Os registros legados sem usuário só são consultados após validar a titularidade do animal.
async function buscarPorBoiId(boiId, usuarioId) {
    const db = getDB();

    const historico = await db.collection("historicoBois")
        .find({
            boi_id: { $in: [boiId, new ObjectId(boiId)] },
            usuario_id: { $in: [usuarioId, new ObjectId(usuarioId), null] }
        })
        .sort({ data_alteracao: -1 })
        .toArray();

    return historico;
}

// Os IDs são obtidos da lista de animais da conta antes desta consulta em lote.
function buscarPesagensDeAnimais(ids, usuarioId, inicio, fim) {
    return getDB().collection("historicoBois").find({
        boi_id: { $in: ids.flatMap(id => [id, new ObjectId(id)]) },
        usuario_id: { $in: [usuarioId, new ObjectId(usuarioId), null] },
        data_alteracao: {
            $gte: inicio, $lt: fim
        }
    }, {
        projection: {
            boi_id: 1, data_alteracao: 1, data_registro: 1, peso: 1,
            "dados_antigos.peso": 1, "dados_novos.peso": 1
        }
    }).sort({ data_alteracao: 1, _id: 1 }).toArray();
}

module.exports = {
    registrar,
    buscarPorBoiId,
    buscarPesagensDeAnimais
};
