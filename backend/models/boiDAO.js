const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");

// Aceita referências antigas em ObjectId e as atuais em texto, sempre da mesma conta.
function filtroUsuario(usuarioId) {
    return { usuario_id: { $in: [usuarioId, ObjectId.createFromHexString(usuarioId)] } };
}

async function listar(usuarioId) {
    return getDB().collection("bois").find(filtroUsuario(usuarioId)).toArray();
}

function listarGenealogia(usuarioId, session) {
    const projection = {
        tipo: 1, sexo: 1, nascimento: 1, paiId: 1, maeId: 1, nome: 1, ID: 1,
        acompanhar_reproducao: 1, composicao: 1, precisaoNascimento: 1, desmama: 1
    };
    return getDB().collection("bois").find(filtroUsuario(usuarioId), { session, projection }).toArray();
}

function nascimentosPorMae(maeId, usuarioId, session) {
    return getDB().collection("bois").find({ ...filtroUsuario(usuarioId), maeId },
        { session, projection: { nascimento: 1, paiId: 1 } }).toArray();
}

function temFilhos(id, usuarioId, session) {
    return getDB().collection("bois").findOne(
        { ...filtroUsuario(usuarioId), $or: [{ paiId: id }, { maeId: id }] },
        { session, projection: { _id: 1 } }
    );
}

async function buscarPorId(id, usuarioId, session) {
    return getDB().collection("bois").findOne(
        { _id: new ObjectId(id), ...filtroUsuario(usuarioId) },
        { session }
    );
}

async function buscarPorIds(ids, usuarioId, session) {
    return getDB().collection("bois").find(
        { _id: { $in: ids }, ...filtroUsuario(usuarioId) },
        { session, projection: { nome: 1, ID: 1, nascimento: 1 } }
    ).toArray();
}

function buscarPorIDAnimal(idAnimal, usuarioId, session) {
    const numeroLegado = Number(idAnimal);
    const identificacoes = [idAnimal];
    if (Number.isFinite(numeroLegado) && String(numeroLegado) === idAnimal) identificacoes.push(numeroLegado);

    return getDB().collection("bois").findOne(
        { ID: { $in: identificacoes }, ...filtroUsuario(usuarioId) },
        { session }
    );
}

async function cadastrar(dados, session) {
    const resultado = await getDB().collection("bois").insertOne(dados, { session });
    return { _id: resultado.insertedId, ...dados };
}

async function atualizar(id, usuarioId, dados, session) {
    return getDB().collection("bois").updateOne(
        { _id: new ObjectId(id), ...filtroUsuario(usuarioId) },
        { $set: dados },
        { session }
    );
}

// Uma escrita no cadastro sincroniza lançamentos vinculados com sua remoção ou edição.
function registrarVinculos(ids, usuarioId, session, campos) {
    const atualizacao = { $inc: { revisao_vinculos: 1 } };
    if (campos) atualizacao.$set = campos;
    return getDB().collection("bois").updateMany(
        { _id: { $in: ids }, ...filtroUsuario(usuarioId) },
        atualizacao,
        { session }
    );
}

function salvarPerfilRelatorio(id, usuarioId, tipo, relatorio, session) {
    return getDB().collection("bois").updateOne(
        { _id: id, tipo, ...filtroUsuario(usuarioId) },
        { $set: { relatorio }, $inc: { revisaoPerfil: 1 } }, { session }
    );
}

async function remover(id, usuarioId, session) {
    return getDB().collection("bois").deleteOne(
        { _id: new ObjectId(id), ...filtroUsuario(usuarioId) },
        { session }
    );
}

function temVinculoLote(id, usuarioId, session) {
    return getDB().collection("bois").findOne({
        ...filtroUsuario(usuarioId),
        $or: [{ "relatorio.lote_id": id }, { lote_matrizes_id: id }]
    }, { session, projection: { _id: 1 } });
}

module.exports = {
    listar,
    listarGenealogia,
    nascimentosPorMae,
    temFilhos,
    buscarPorId,
    buscarPorIds,
    buscarPorIDAnimal,
    cadastrar,
    atualizar,
    registrarVinculos,
    temVinculoLote, salvarPerfilRelatorio,
    remover
};
