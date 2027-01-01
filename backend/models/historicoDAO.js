const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");
const { pesoDaPesagem, temManejo } = require("../utils/pesagens");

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

// O dia do manejo prevalece sobre o instante UTC. Registros antigos sem dia
// explícito usam a data UTC da ficha. No mesmo dia, vale o desempate do relatório.
function historicoOrdenado(filtro, session) {
    const diaLegado = {
        $dateToString: {
            format: "%Y-%m-%d",
            date: { $convert: { input: "$data_alteracao", to: "date", onError: null } }
        }
    };
    return colecaoHistorico().aggregate([
        { $match: filtro },
        { $set: { diaOrdenacao: { $ifNull: ["$data_registro", diaLegado] } } },
        { $sort: { diaOrdenacao: -1, data_alteracao: -1, _id: -1 } },
        { $unset: "diaOrdenacao" }
    ], { session });
}

function buscarPorBoiId(boiId, usuarioId, session) {
    return historicoOrdenado(filtroHistorico([boiId], usuarioId), session).toArray();
}

async function buscarUltimaPesagem(boiId, usuarioId, session) {
    const registros = historicoOrdenado({
        ...filtroHistorico([boiId], usuarioId),
        tipo_registro: { $ne: "edicao" },
        $or: [{ peso: { $exists: true } }, { "dados_novos.peso": { $exists: true } }]
    }, session);
    for await (const registro of registros) {
        if (pesoDaPesagem(registro) !== null) return registro;
    }
    return null;
}

function registroMisto(registro) {
    return registro.dados_novos || temManejo(registro) || temManejo(registro.dados_antigos);
}

async function corrigirPesagem(registro, boiId, usuarioId, peso, session, data) {
    // Ao mudar o dia, separe a medição sem mover a edição ou o manejo original.
    if (data && registroMisto(registro)) {
        await removerPesagem(registro, boiId, usuarioId, session);
        return registrar({
            boi_id: boiId, usuario_id: usuarioId, tipo_registro: "manual",
            peso, peso_corrigido_em: new Date(), peso_anterior: pesoDaPesagem(registro),
            data_registro: data, data_alteracao: new Date(data)
        }, session);
    }
    const campoPeso = registro.dados_novos ? "dados_novos.peso" : "peso";
    return colecaoHistorico().updateOne({
        ...filtroHistorico([boiId], usuarioId), _id: registro._id
    }, {
        $set: {
            [campoPeso]: peso, peso_corrigido_em: new Date(), peso_anterior: pesoDaPesagem(registro),
            ...(data ? { data_registro: data, data_alteracao: new Date(data) } : {})
        },
        $inc: { revisao: 1 }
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
            pesagem_removida: 1, peso_corrigido_em: 1, "dados_antigos.peso": 1, "dados_novos.peso": 1
        }
    }).sort({ data_alteracao: 1, _id: 1 }).toArray();
}

function buscarPesagem(id, boiId, usuarioId, session) {
    return colecaoHistorico().findOne({ ...filtroHistorico([boiId], usuarioId), _id: id }, { session });
}

function removerPesagem(registro, boiId, usuarioId, session) {
    const filtro = { ...filtroHistorico([boiId], usuarioId), _id: registro._id };
    // As fichas antigas podem conter alterações de manejo na mesma entrada.
    if (registroMisto(registro)) {
        return colecaoHistorico().updateOne(filtro, { $set: { pesagem_removida: true } }, { session });
    }
    return colecaoHistorico().deleteOne(filtro, { session });
}

module.exports = {
    buscarPesagem, removerPesagem, registrar, buscarPorBoiId, buscarUltimaPesagem, corrigirPesagem,
    buscarPesagensDeAnimais
};
