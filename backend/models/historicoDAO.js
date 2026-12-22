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

module.exports = {
    registrar,
    buscarPorBoiId
};
