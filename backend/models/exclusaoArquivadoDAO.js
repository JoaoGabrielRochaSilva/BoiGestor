const { ObjectId } = require("mongodb");
const { getDB } = require("../config/database");

// As referências antigas podem ser texto ou ObjectId. A escrita nunca inclui registros sem dono.
function referencias(id) {
    return { $in: [String(id), new ObjectId(id)] };
}

function filtros(id, usuarioId) {
    const conta = { usuario_id: referencias(usuarioId) };
    const animal = referencias(id);
    const individual = { ...conta, boi_id: animal };
    const canceladas = {
        ...individual, data_aplicacao: null, vacina_aplicada: null, animal_aplicado: null,
        cancelada_em: { $type: "date" }
    };
    const lotes = { ...conta, animais_ids: animal };
    return { conta, animal, individual, canceladas, lotes };
}

async function consultarVinculos(arquivo, usuarioId, session) {
    const db = getDB();
    const { conta, animal, individual, canceladas, lotes } = filtros(arquivo._id, usuarioId);
    const contar = (colecao, filtro) => db.collection(colecao).countDocuments(filtro, { session });
    // Referências sem titular também impedem a exclusão. Nunca as inclua nas escritas.
    const protegidos = { usuario_id: { $in: [...conta.usuario_id.$in, null] } };
    const filhos = { ...protegidos, $or: [{ paiId: animal }, { maeId: animal }] };
    const historico = await db.collection("historicoBois").find(individual, {
        session, projection: {
            tipo_registro: 1, peso: 1, pesagem_removida: 1, peso_corrigido_em: 1,
            producao: 1, alimentacao: 1, "dados_antigos.peso": 1, "dados_novos.peso": 1,
            "dados_antigos.alimentacao": 1, "dados_antigos.producao": 1,
            "dados_novos.alimentacao": 1, "dados_novos.producao": 1
        }
    }).toArray();

    // O vínculo de uma cria com o parto é definido pelo par mãe e dia do nascimento.
    let partos = 0;
    if (arquivo.maeId && arquivo.nascimento && ObjectId.isValid(arquivo.maeId)) {
        const mae = referencias(arquivo.maeId);
        partos = await contar("eventosReprodutivos", {
            ...protegidos, matriz_id: mae, tipo: "parto", data: arquivo.nascimento
        });
        partos += await contar("lactacoes", {
            ...protegidos, animal_id: mae, "inicial.inicio": arquivo.nascimento
        });
    }
    // Não paralelize consultas na mesma sessão transacional.
    return {
        historico, partos,
        ativos: await contar("bois", { ...protegidos, _id: arquivo._id }),
        filhosAtivos: await contar("bois", filhos),
        filhosFamiliares: await contar("familiares", filhos),
        eventos: await contar("eventosReprodutivos", {
            ...protegidos, $or: [{ matriz_id: animal }, { reprodutor_id: animal }]
        }),
        lactacoes: await contar("lactacoes", { ...protegidos, animal_id: animal }),
        registros: await contar("relatorioRegistros", { ...protegidos, alvo_id: animal, tipo: { $ne: "trato_lote" } }),
        semDono: await contar("historicoBois", { boi_id: animal, usuario_id: null }) +
            await contar("aplicacoes_vacina", { boi_id: animal, usuario_id: null }) +
            await contar("lotes_vacinacao", { animais_ids: animal, usuario_id: null }),
        doses: await contar("aplicacoes_vacina", individual),
        canceladas: await contar("aplicacoes_vacina", canceladas),
        lotes: await contar("lotes_vacinacao", lotes)
    };
}

async function removerRegistros(id, usuarioId, session) {
    const db = getDB();
    const { animal, individual, canceladas, lotes } = filtros(id, usuarioId);
    const historico = await db.collection("historicoBois").deleteMany(individual, { session });
    const doses = await db.collection("aplicacoes_vacina").deleteMany(canceladas, { session });
    // Invalida formulários de lote abertos antes da retirada. Preserve inclusive lotes vazios.
    const atualizados = await db.collection("lotes_vacinacao").updateMany(lotes, {
        $pull: { animais_ids: animal }, $inc: { revisao: 1 }
    }, { session });
    return { historico: historico.deletedCount, canceladas: doses.deletedCount, lotes: atualizados.modifiedCount };
}

function previas() {
    return getDB().collection("previasExclusao");
}

function prepararColecao() {
    return previas().createIndex({ expiraEm: 1 }, { expireAfterSeconds: 0 });
}

// A prévia guarda referências e contagens, nunca cópias das fichas. A validade
// também é verificada na consulta, pois a limpeza por TTL é assíncrona.
async function salvarGrupo(usuarioId, previaId, ids, elegiveis, final) {
    const expiraEm = new Date(Date.now() + 15 * 60 * 1000);
    if (!previaId) {
        const resultado = await previas().insertOne({
            usuario_id: usuarioId, expiraEm, ids, elegiveis, pronta: final, processados: 0
        });
        return resultado.insertedId;
    }
    const resultado = await previas().updateOne({
        _id: previaId, usuario_id: usuarioId, expiraEm: { $gt: new Date() },
        pronta: false, ids: { $nin: ids }
    }, {
        $push: { ids: { $each: ids }, elegiveis: { $each: elegiveis } },
        $set: { pronta: final, expiraEm }
    });
    return resultado.matchedCount ? previaId : null;
}

// Reserve cada grupo uma única vez. Se a resposta se perder, uma nova
// análise é necessária para que o operador confira o que ainda existe.
function reservarGrupo(usuarioId, previaId, total, inicio, ids) {
    const tamanho = ids.length;
    const selecao = Object.fromEntries(ids.map((id, i) => [`elegiveis.${inicio + i}.id`, id]));
    return previas().findOneAndUpdate({
        _id: previaId, usuario_id: usuarioId, pronta: true, expiraEm: { $gt: new Date() },
        processados: inicio, elegiveis: { $size: total }, ...selecao
    }, {
        $inc: { processados: tamanho }
    }, { projection: { ids: 0, elegiveis: { $slice: [inicio, tamanho] } } });
}

module.exports = { consultarVinculos, removerRegistros, prepararColecao, salvarGrupo, reservarGrupo };
