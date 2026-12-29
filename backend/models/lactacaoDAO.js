const { getDB } = require("../config/database");

function colecao() {
    return getDB().collection("lactacoes");
}

function prepararColecao() {
    return colecao().createIndex({ usuario_id: 1, animal_id: 1 }, { unique: true });
}

function listar(usuarioId, ids, session) {
    return colecao().find({ usuario_id: usuarioId, animal_id: { $in: ids } }, { session }).toArray();
}

// Os partos permanecem em eventosReprodutivos. Apenas a situação inicial e as secagens são manuais.
function salvar(usuarioId, animalId, inicial, secagens, session) {
    return colecao().updateOne({ usuario_id: usuarioId, animal_id: animalId },
        { $set: { inicial, secagens }, $inc: { revisao: 1 } }, { upsert: true, session });
}

module.exports = { prepararColecao, listar, salvar };
