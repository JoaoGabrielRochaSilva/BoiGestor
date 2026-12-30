const { getDB } = require("../config/database");

function eventos() {
    return getDB().collection("eventosReprodutivos");
}

async function prepararColecao() {
    await Promise.all([
        eventos().createIndex({ usuario_id: 1, matriz_id: 1, data: 1, tipo: 1 }, { unique: true }),
        eventos().createIndex({ usuario_id: 1, reprodutor_id: 1, data: 1 })
    ]);
}

function listar(usuarioId, matrizes, ate, session) {
    const filtro = { usuario_id: usuarioId, matriz_id: { $in: matrizes } };
    if (ate) filtro.data = { $lte: ate };
    return eventos().find(filtro, { session }).sort({ data: 1, _id: 1 }).toArray();
}

function temEvento(id, usuarioId, session, ate) {
    const filtro = { usuario_id: usuarioId, $or: [{ matriz_id: id }, { reprodutor_id: id }] };
    if (ate) filtro.data = { $lte: ate };
    return eventos().findOne(filtro,
        { session, projection: { _id: 1 } });
}

function buscarParto(usuarioId, matrizId, data, session) {
    return eventos().findOne({ usuario_id: usuarioId, matriz_id: matrizId, data, tipo: "parto" },
        { session, projection: { _id: 1 } });
}

function listarPartos(usuarioId, ate) {
    return eventos().find({ usuario_id: usuarioId, tipo: "parto", data: { $lte: ate } },
        { projection: { matriz_id: 1, data: 1 } }).sort({ data: 1 }).toArray();
}

function contarCoberturas(usuarioId, reprodutorId, data, session, excetoId) {
    const filtro = { usuario_id: usuarioId, reprodutor_id: reprodutorId, tipo: "cobertura", metodo: "cobertura", data };
    if (excetoId) filtro._id = { $ne: excetoId };
    return eventos().countDocuments(filtro, { session });
}

function listarCoberturas(usuarioId, reprodutores, inicio, fim) {
    return eventos().aggregate([
        { $match: {
            usuario_id: usuarioId, reprodutor_id: { $in: reprodutores },
            tipo: "cobertura", metodo: "cobertura", data: { $gte: inicio, $lte: fim }
        } },
        { $group: { _id: { reprodutor: "$reprodutor_id", data: "$data" }, valor: { $sum: 1 } } }
    ]).toArray();
}

function salvar(registro, anterior, session) {
    if (!anterior) return eventos().insertOne(registro, { session });
    const { _id, usuario_id, ...campos } = registro;
    return eventos().updateOne({ _id, usuario_id, matriz_id: anterior.matriz_id }, { $set: campos }, { session });
}

function remover(evento, session) {
    const { _id, usuario_id, matriz_id } = evento;
    return eventos().deleteOne({ _id, usuario_id, matriz_id }, { session });
}

function temComoReprodutor(id, usuarioId, session) {
    return eventos().findOne({ usuario_id: usuarioId, reprodutor_id: id }, { session, projection: { _id: 1 } });
}

module.exports = {
    temComoReprodutor, prepararColecao, listar, temEvento, buscarParto, listarPartos,
    listarCoberturas, contarCoberturas, salvar, remover
};
