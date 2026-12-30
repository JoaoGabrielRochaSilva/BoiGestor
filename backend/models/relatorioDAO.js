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

// Disputa a mesma escrita da exclusão para impedir novos vínculos com um lote removido.
function reservarLote(id, usuarioId, session) {
    return getDB().collection("relatorioLotes").findOneAndUpdate(
        { _id: id, usuario_id: usuarioId }, { $inc: { revisao_vinculos: 1 } }, { session }
    );
}

function buscarLote(id, usuarioId, session) {
    return getDB().collection("relatorioLotes").findOne({ _id: id, usuario_id: usuarioId }, { session });
}

function temTrato(id, usuarioId, session) {
    return getDB().collection("relatorioRegistros").findOne(
        { usuario_id: usuarioId, alvo_id: id.toString(), tipo: "trato_lote" }, { session, projection: { _id: 1 } }
    );
}

function removerLote(id, usuarioId, session) {
    return getDB().collection("relatorioLotes").deleteOne({ _id: id, usuario_id: usuarioId }, { session });
}

async function salvarLote(usuarioId, id, dados, revisao) {
    const lotes = getDB().collection("relatorioLotes");
    try {
        if (id) {
            const filtro = {
                _id: id, usuario_id: usuarioId, finalidade: dados.finalidade,
                revisao: revisao === 0 ? { $in: [null, 0] } : revisao
            };
            const resultado = await lotes.updateOne(filtro, { $set: dados, $inc: { revisao: 1 } });
            if (resultado.matchedCount) return "salvo";
            if ((await buscarLote(id, usuarioId))?.finalidade === dados.finalidade) {
                return "desatualizado";
            }
            return "inexistente";
        }
        await lotes.insertOne({ usuario_id: usuarioId, ...dados });
        return "salvo";
    } catch (erro) {
        if (erro.code === 11000) return "duplicado";
        throw erro;
    }
}

function buscarRegistro(id, usuarioId, session) {
    return getDB().collection("relatorioRegistros").findOne({ _id: id, usuario_id: usuarioId }, { session });
}

function totalManualCoberturas(usuarioId, reprodutorId, data, session) {
    return getDB().collection("relatorioRegistros").findOne(
        { usuario_id: usuarioId, tipo: "reprodutor", alvo_id: String(reprodutorId), data },
        { session, projection: { valor: 1 } }
    );
}

function removerRegistro(id, usuarioId, session) {
    return getDB().collection("relatorioRegistros").deleteOne({ _id: id, usuario_id: usuarioId }, { session });
}

async function salvarRegistro(usuarioId, dados, session, id) {
    if (id) {
        return getDB().collection("relatorioRegistros").updateOne(
            { _id: id, usuario_id: usuarioId }, { $set: dados, $inc: { revisao: 1 } }, { session }
        );
    }
    if (dados.tipo === "leite") {
        // O índice único arbitra inclusões concorrentes. Correções exigem id e revisão.
        return getDB().collection("relatorioRegistros").insertOne({ ...dados, usuario_id: usuarioId, revisao: 1 }, { session });
    }
    const { tipo, alvo_id, data, ...campos } = dados;
    const filtro = { usuario_id: usuarioId, tipo, alvo_id, data };
    const atualizacao = { $set: campos, $inc: { revisao: 1 } };
    if (tipo === "trato_animal" || tipo === "trato_lote") {
        // No relançamento, só inicializa campos vazios se o dia ainda não existir.
        // A edição por id e revisão acima permite limpar um valor explicitamente.
        const iniciais = {};
        for (const chave of ["planejado", "fornecido", "observacao"]) {
            if (campos[chave] === null || campos[chave] === "") {
                iniciais[chave] = campos[chave];
                delete campos[chave];
            }
        }
        if (Object.keys(iniciais).length) atualizacao.$setOnInsert = iniciais;
    }
    await getDB().collection("relatorioRegistros").updateOne(filtro, atualizacao, { upsert: true, session });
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

function listarLeite(usuarioId, alvoId, fim, session) {
    const filtro = { usuario_id: usuarioId, alvo_id: alvoId, tipo: "leite" };
    if (fim) filtro.data = { $lte: fim };
    return getDB().collection("relatorioRegistros").find(filtro,
        { session, projection: { _id: 0, data: 1, valor: 1 } }).toArray();
}

function temTratoAnterior(usuarioId, alvoId, dia, session) {
    return getDB().collection("relatorioRegistros").findOne(
        { usuario_id: usuarioId, alvo_id: alvoId, tipo: "trato_animal", data: { $lt: dia } },
        { session, projection: { _id: 1 } }
    );
}

function temMedicao(usuarioId, alvoId, tipo, session, ate) {
    const filtro = { usuario_id: usuarioId, alvo_id: alvoId, tipo };
    if (ate) filtro.data = { $lte: ate };
    return getDB().collection("relatorioRegistros").findOne(filtro, { session, projection: { _id: 1 } });
}

module.exports = {
    temMedicao, temTratoAnterior, listarLeite, totalManualCoberturas,
    prepararColecoes, listarLotes, buscarLote, reservarLote, salvarLote, removerLote, temTrato,
    buscarRegistro, salvarRegistro, removerRegistro, listarRegistros, listarMedicoes
};
