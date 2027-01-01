const { getDB } = require("../config/database");

function familiares() {
    return getDB().collection("familiares");
}

function prepararColecao() {
    return Promise.all([
        familiares().createIndex({ usuario_id: 1 }),
        familiares().createIndex({ usuario_id: 1, origem: 1, arquivadoEm: -1 })
    ]);
}

function listarArquivados(usuarioId) {
    const projection = { nome: 1, ID: 1, tipo: 1, raca: 1, motivoSaida: 1, arquivadoEm: 1, revisaoArquivo: 1 };
    return familiares().find({ usuario_id: usuarioId, origem: "arquivado" }, { projection })
        .sort({ arquivadoEm: -1 }).toArray();
}

function buscarArquivoCompleto(_id, usuarioId, session) {
    return familiares().findOne({ _id, usuario_id: usuarioId, origem: "arquivado" }, { session });
}

function retirarArquivo(_id, usuarioId, revisao, session) {
    return familiares().deleteOne({
        _id, usuario_id: usuarioId, origem: "arquivado",
        revisaoArquivo: revisao === 0 ? { $in: [null, 0] } : revisao
    }, { session });
}

function buscarArquivado(_id, usuarioId) {
    const projection = {
        nome: 1, ID: 1, tipo: 1, raca: 1, motivoSaida: 1, arquivadoEm: 1, nascimento: 1,
        sexo: 1, peso: 1, paiId: 1, maeId: 1, procedencia: 1, versaoArquivo: 1
    };
    return familiares().findOne({ _id, usuario_id: usuarioId, origem: "arquivado" }, { projection });
}

function identificarFamiliares(usuarioId, ids) {
    return familiares().find({ usuario_id: usuarioId, _id: { $in: ids } },
        { projection: { nome: 1, ID: 1 } }).toArray();
}

function listar(usuarioId, session) {
    const projection = {
        nome: 1, ID: 1, revisaoGenetica: 1, raca: 1, composicao: 1, origem: 1, sexo: 1, nascimento: 1, precisaoNascimento: 1,
        paiId: 1, maeId: 1, filiacaoPai: 1, filiacaoMae: 1, fazenda: 1, registro: 1, central: 1, observacao: 1,
        motivoSaida: 1, procedencia: 1, desmama: 1, peso: 1, tipo: 1, acompanhar_reproducao: 1
    };
    return familiares().find({ usuario_id: usuarioId }, { session, projection }).toArray();
}

function nascimentosPorMae(maeId, usuarioId, session) {
    return familiares().find({ usuario_id: usuarioId, origem: "arquivado", maeId },
        { session, projection: { nascimento: 1, paiId: 1 } }).toArray();
}

function identificarArquivados(usuarioId, ids) {
    return familiares().find({ usuario_id: usuarioId, origem: "arquivado", _id: { $in: ids } },
        { projection: { nome: 1, ID: 1 } }).toArray();
}

function temFilhos(id, usuarioId, session) {
    return familiares().findOne(
        { usuario_id: usuarioId, $or: [{ paiId: id }, { maeId: id }] },
        { session, projection: { _id: 1 } }
    );
}

function cadastrar(dados, usuarioId, session) {
    return familiares().insertOne({ ...dados, usuario_id: usuarioId }, { session });
}

function buscarExterno(id, usuarioId, session) {
    return familiares().findOne({ _id: id, usuario_id: usuarioId, origem: "externo" }, { session });
}

function atualizarExterno(id, usuarioId, dados, session) {
    return familiares().updateOne({ _id: id, usuario_id: usuarioId, origem: "externo" },
        { $set: dados, $inc: { revisaoGenetica: 1 } }, { session });
}

function removerExterno(id, usuarioId, session) {
    return familiares().deleteOne({ _id: id, usuario_id: usuarioId, origem: "externo" }, { session });
}

module.exports = {
    buscarArquivoCompleto, retirarArquivo, listarArquivados, buscarArquivado, identificarFamiliares,
    prepararColecao, listar, nascimentosPorMae, identificarArquivados, temFilhos, cadastrar, buscarExterno,
    atualizarExterno, removerExterno
};
