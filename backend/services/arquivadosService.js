const { sexoDoTipo } = require("../utils/tipoAnimal");

// A genealogia lê os campos da raiz também nos arquivos anteriores à versão 1.
// Preserve a ausência de campos opcionais de manejo sem convertê-los em null.
const camposRestauracao = [
    "alimentacao", "producao", "vacina", "relatorio", "lote_matrizes_id", "ultima_pesagem_id",
    "revisaoGenetica", "revisaoPerfil", "revisaoLoteMatrizes", "revisao_vinculos"
];

function prepararArquivo(animal, motivoSaida) {
    const { _id, nome, ID, raca, nascimento, paiId, maeId, composicao, precisaoNascimento,
        filiacaoPai, filiacaoMae, procedencia, desmama, peso, tipo, acompanhar_reproducao } = animal;
    const dadosRestauracao = {};
    for (const campo of camposRestauracao) {
        if (animal[campo] !== undefined) dadosRestauracao[campo] = animal[campo];
    }

    return {
        _id, nome, ID, raca, nascimento, paiId, maeId, composicao, precisaoNascimento,
        filiacaoPai, filiacaoMae, procedencia, desmama, peso, tipo, acompanhar_reproducao,
        sexo: animal.sexo || sexoDoTipo(animal), origem: "arquivado",
        motivoSaida: motivoSaida ?? null, arquivadoEm: new Date(),
        versaoArquivo: 1, revisaoArquivo: 1, dadosRestauracao
    };
}

module.exports = { prepararArquivo };
