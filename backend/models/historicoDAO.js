const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");
const { pesoDaPesagem } = require("../utils/pesagens");

function colecaoHistorico() {
    return getDB().collection("historicoBois");
}

// Os registros legados sem usuário são acessados após validar a titularidade do animal.
function filtroHistorico(ids, usuarioId) {
    return {
        boi_id: { $in: ids.flatMap(id => [id, new ObjectId(id)]) },
        usuario_id: { $in: [usuarioId, new ObjectId(usuarioId), null] }
    };
}

async function registrar(dados, session) {
    const resultado = await colecaoHistorico().insertOne(dados, { session });
    return { _id: resultado.insertedId, ...dados };
}

function buscarPorBoiId(boiId, usuarioId) {
    return colecaoHistorico().find(filtroHistorico([boiId], usuarioId))
        .sort({ data_alteracao: -1, _id: -1 }).toArray();
}

async function buscarUltimaPesagem(boiId, usuarioId, session) {
    const registros = colecaoHistorico().find({
        ...filtroHistorico([boiId], usuarioId),
        tipo_registro: { $ne: "edicao" },
        $or: [{ peso: { $exists: true } }, { "dados_novos.peso": { $exists: true } }]
    }, { session }).sort({ data_alteracao: -1, _id: -1 });
    for await (const registro of registros) {
        if (pesoDaPesagem(registro) !== null) return registro;
    }
    return null;
}

function corrigirPesagem(registro, boiId, usuarioId, peso, session) {
    const campoPeso = registro.dados_novos ? "dados_novos.peso" : "peso";
    return colecaoHistorico().updateOne({
        ...filtroHistorico([boiId], usuarioId), _id: registro._id
    }, {
        $set: { [campoPeso]: peso, peso_corrigido_em: new Date(), peso_anterior: pesoDaPesagem(registro) }
    }, { session });
}

function buscarPesagensDeAnimais(ids, usuarioId, inicio, fim) {
    return colecaoHistorico().find({
        ...filtroHistorico(ids, usuarioId),
        tipo_registro: { $ne: "edicao" },
        data_alteracao: { $gte: inicio, $lt: fim }
    }, {
        projection: {
            boi_id: 1, tipo_registro: 1, data_alteracao: 1, data_registro: 1, peso: 1,
            peso_corrigido_em: 1, "dados_antigos.peso": 1, "dados_novos.peso": 1
        }
    }).sort({ data_alteracao: 1, _id: 1 }).toArray();
}

module.exports = { registrar, buscarPorBoiId, buscarUltimaPesagem, corrigirPesagem, buscarPesagensDeAnimais };
