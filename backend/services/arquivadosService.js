const { ObjectId } = require("mongodb");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { pesoDaPesagem } = require("../utils/pesagens");
const geneticaDAO = require("../models/geneticaDAO");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");
const { sexoDoTipo } = require("../utils/tipoAnimal");

// A genealogia lê os campos da raiz também nos arquivos anteriores à versão 1.
// Preserve a ausência de campos opcionais de manejo sem convertê-los em null.
const camposRestauracao = [
    "alimentacao", "producao", "vacina", "relatorio", "lote_matrizes_id", "ultima_pesagem_id",
    "revisaoGenetica", "revisaoPerfil", "revisaoLoteMatrizes", "revisao_vinculos"
];

const camposFicha = [
    "_id", "nome", "ID", "raca", "nascimento", "paiId", "maeId", "composicao", "precisaoNascimento",
    "filiacaoPai", "filiacaoMae", "procedencia", "desmama", "peso", "tipo", "acompanhar_reproducao", "sexo"
];

function copiarCampos(origem, campos) {
    const dados = {};
    for (const campo of campos) {
        if (origem?.[campo] !== undefined) dados[campo] = origem[campo];
    }
    return dados;
}

function validarReferencias(itens) {
    if (!Array.isArray(itens) || !itens.length || itens.length > 50) {
        throw new ErroAplicacao(400, "Envie de 1 a 50 animais por solicitação.");
    }
    const ids = new Set();
    for (const item of itens) {
        if (typeof item?.id !== "string" || !ObjectId.isValid(item.id) || ids.has(item.id.toLowerCase()) ||
            !Number.isSafeInteger(item.revisaoArquivo) || item.revisaoArquivo < 0) {
            throw new ErroAplicacao(400, "Confira as identificações e revisões dos arquivos.");
        }
        ids.add(item.id.toLowerCase());
    }
}

function prepararArquivo(animal, motivoSaida) {
    return {
        ...copiarCampos(animal, camposFicha),
        sexo: animal.sexo || sexoDoTipo(animal), origem: "arquivado",
        motivoSaida: motivoSaida ?? null, arquivadoEm: new Date(),
        versaoArquivo: 1, revisaoArquivo: (animal.revisaoGenetica ?? 0) + 1,
        dadosRestauracao: copiarCampos(animal, camposRestauracao)
    };
}

// Uma ficha aberta antes da saída não pode sobrescrever o cadastro restaurado.
function recuperarFicha(arquivo) {
    const animal = {
        ...copiarCampos(arquivo, camposFicha),
        // Em fichas antigas, o manejo pode estar na raiz. O formato atual tem precedência.
        ...copiarCampos(arquivo, ["producao", "alimentacao"]),
        ...copiarCampos(arquivo.dadosRestauracao, camposRestauracao)
    };
    for (const campo of ["revisaoGenetica", "revisaoPerfil", "revisaoLoteMatrizes", "revisao_vinculos"]) {
        animal[campo] = (animal[campo] ?? 0) + 1;
    }
    return animal;
}

function formatar({ _id, ...campos }) {
    return { id: String(_id), ...campos };
}

async function listar(usuarioId) {
    return (await geneticaDAO.listarArquivados(usuarioId)).map(formatar);
}

async function identificarPais(usuarioId, paiId, maeId) {
    const ids = [paiId, maeId].filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
    if (!ids.length) return {};
    const [ativos, familiares] = await Promise.all([
        boiDAO.buscarPorIds(ids, usuarioId), geneticaDAO.identificarFamiliares(usuarioId, ids)
    ]);
    const nomes = new Map([...ativos, ...familiares].map(item => [String(item._id), formatar(item)]));
    return { pai: nomes.get(String(paiId)), mae: nomes.get(String(maeId)) };
}

async function consultar(id, usuarioId) {
    const arquivo = await geneticaDAO.buscarArquivado(id, usuarioId);
    if (!arquivo) throw new ErroAplicacao(404, "Animal arquivado não encontrado.");
    // A titularidade foi conferida antes da consulta a pesagens legadas sem usuário.
    const { paiId, maeId, ...animal } = arquivo;
    const [pais, historico, vacinacoes] = await Promise.all([
        identificarPais(usuarioId, paiId, maeId),
        historicoDAO.buscarPorBoiId(String(id), usuarioId),
        vacinacaoDAO.historicoAnimal(id, usuarioId)
    ]);
    const pesagens = [];
    for (const registro of historico) {
        const peso = pesoDaPesagem(registro);
        if (peso === null) continue;
        const instante = registro.data_alteracao && new Date(registro.data_alteracao);
        const diaLegado = instante ? instante.toJSON()?.slice(0, 10) : null;
        pesagens.push({ peso, data: registro.data_registro || diaLegado });
    }
    return { ...formatar(animal), ...pais, pesagens, vacinacoes };
}

module.exports = { validarReferencias, prepararArquivo, recuperarFicha, listar, consultar };
