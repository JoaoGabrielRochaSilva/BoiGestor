const { racas, naoInformada } = require("../utils/racas");
const { coeficiente } = require("./consanguinidadeService");
const boiDAO = require("../models/boiDAO");
const geneticaDAO = require("../models/geneticaDAO");
const { acompanhaReproducao, finalidadeAnimal, sexoDoTipo } = require("../utils/tipoAnimal");

const geracoes = 3;
const escala = 10000;

function chave(raca) {
    return raca.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

// Uma composição parcial mantém a fração restante desconhecida. Não usamos a raça livre da ficha.
function validarComposicao(valor) {
    if (valor === null) return { composicao: null };
    if (!Array.isArray(valor) || !valor.length || valor.length > 32) {
        return { erro: "Informe de 1 a 32 raças ou remova a composição." };
    }
    const composicao = [];
    const vistas = new Set();
    let total = 0;
    for (const item of valor) {
        const raca = typeof item?.raca === "string" ? item.raca.trim().replace(/\s+/g, " ") : "";
        const percentual = item?.percentual;
        if (!racas.includes(raca)) return { erro: "Selecione uma raça da lista." };
        if (vistas.has(chave(raca))) {
            return { erro: "Informe o nome de cada raça uma única vez." };
        }
        if (!Number.isFinite(percentual) || percentual <= 0 || percentual > 100 ||
            Math.round(percentual * escala) / escala !== percentual) {
            return { erro: "Informe percentuais positivos de até 100%, com no máximo quatro casas decimais." };
        }
        vistas.add(chave(raca));
        total += Math.round(percentual * escala);
        composicao.push({ raca, percentual });
    }
    if (total > 100 * escala) return { erro: "A soma dos percentuais não pode ultrapassar 100%." };
    return { composicao };
}

function combinar(pai = [], mae = []) {
    const racas = new Map();
    for (const { raca, percentual } of [...pai, ...mae]) {
        const id = chave(raca);
        if (!racas.has(id)) racas.set(id, { raca, percentual: 0 });
        racas.get(id).percentual += percentual / 2;
    }
    return [...racas.values()].sort((a, b) => b.percentual - a.percentual);
}

function resumo(racas) {
    const total = racas.reduce((soma, item) => soma + item.percentual, 0);
    return { racas, desconhecido: Math.max(0, 100 - total) };
}

// Calcula dos antepassados para a cria. Só os dados informados são persistidos.
function estimar(id, indice, calculados = new Map()) {
    const pilha = [id];
    const ativos = new Set();
    while (pilha.length) {
        const atual = pilha.at(-1);
        const animal = indice.get(atual);
        if (!animal || calculados.has(atual)) {
            pilha.pop();
            continue;
        }
        if (!animal.composicao && !ativos.has(atual)) {
            ativos.add(atual);
            for (const parental of [animal.paiId, animal.maeId]) {
                if (indice.has(parental) && !ativos.has(parental)) pilha.push(parental);
            }
            continue;
        }
        calculados.set(atual, animal.composicao || combinar(calculados.get(animal.paiId), calculados.get(animal.maeId)));
        ativos.delete(atual);
        pilha.pop();
    }
    return calculados.get(id) || [];
}

// Calcula apenas para exibição e consulta a outra coleção só quando faltar um ancestral.
async function incluirRacasEstimadas(registros, carregarComplemento) {
    const semRaca = registros.filter(animal => animal.raca === naoInformada && !animal.composicao &&
        (animal.paiId || animal.maeId));
    if (!semRaca.length) return;

    const indice = new Map(registros.map(animal => [String(animal._id), animal]));
    const falta = id => id && !indice.has(id);
    if (semRaca.some(animal => falta(animal.paiId) || falta(animal.maeId))) {
        for (const item of await carregarComplemento()) indice.set(String(item._id), item);
    }
    const cache = new Map();
    for (const animal of semRaca) {
        const racas = estimar(String(animal._id), indice, cache);
        if (racas.length) animal.racaEstimada = racas.map(item => item.raca).join(" × ");
    }
}

// A busca em largura guarda a menor distância até cada ancestral, mesmo em ramos repetidos.
function linhagem(id, indice) {
    const distancias = new Map([[id, 0]]);
    let completa = true;
    for (const [atual, nivel] of distancias) {
        const animal = indice.get(atual);
        for (const parental of [animal.paiId, animal.maeId]) {
            if (!indice.has(parental)) {
                if (nivel < geracoes) completa = false;
            } else if (!distancias.has(parental)) {
                distancias.set(parental, nivel + 1);
            }
        }
    }
    return { distancias, completa };
}

function parentesco(paiId, maeId, indice) {
    const pai = linhagem(paiId, indice);
    const mae = linhagem(maeId, indice);
    const comuns = [...pai.distancias.keys()].filter(id => mae.distancias.has(id));
    const direta = pai.distancias.get(maeId) || mae.distancias.get(paiId);
    const paisComuns = comuns.filter(id => pai.distancias.get(id) === 1 && mae.distancias.get(id) === 1);
    let relacao;
    if (direta === 1) relacao = mae.distancias.has(paiId) ? "Pai e filha" : "Mãe e filho";
    else if (direta === 2) relacao = mae.distancias.has(paiId) ? "Avô e neta" : "Avó e neto";
    else if (direta) relacao = "Ancestral e descendente";
    else if (paisComuns.length === 2) relacao = "Irmãos completos";
    else if (paisComuns.length) {
        const outro = indice.get(paiId).paiId === paisComuns[0] ? "maeId" : "paiId";
        relacao = indice.get(paiId)[outro] && indice.get(maeId)[outro]
            ? "Meio-irmãos" : "Irmãos com um dos pais em comum e filiação incompleta";
    } else if (comuns.length) relacao = "Ancestrais em comum";

    const situacao = relacao ? "parentes" : pai.completa && mae.completa ? "semVinculo" : "incompleto";
    const fracao = relacao ? coeficiente(paiId, maeId, indice) : situacao === "semVinculo" ? 0 : null;
    return {
        situacao, geracoes, relacao, coeficiente: fracao, incompleto: !pai.completa || !mae.completa,
        comuns: comuns.slice(0, 5).map(id => {
            const { nome, ID } = indice.get(id);
            return { nome, ID };
        })
    };
}

async function carregarIndice(usuarioId, session) {
    const animais = await boiDAO.listarGenealogia(usuarioId, session);
    const familiares = await geneticaDAO.listar(usuarioId, session);
    return new Map(animais.concat(familiares).map(item => [item._id.toString(), item]));
}

async function preverCria(usuarioId, paiId, maeId, pai, mae) {
    const indice = await carregarIndice(usuarioId);
    if ((paiId && !indice.has(paiId)) || (maeId && !indice.has(maeId))) return null;
    const cache = new Map();
    return resumo(combinar(paiId ? estimar(paiId, indice, cache) : pai || [],
        maeId ? estimar(maeId, indice, cache) : mae || []));
}

async function composicao(usuarioId, id) {
    const indice = await carregarIndice(usuarioId);
    if (!indice.has(id)) return null;
    const animal = indice.get(id);
    const paisConhecidos = indice.has(animal.paiId) && indice.has(animal.maeId);
    const avaliacao = paisConhecidos ? parentesco(animal.paiId, animal.maeId, indice) : null;
    return {
        ...resumo(estimar(id, indice)), informada: Boolean(animal.composicao),
        coeficiente: avaliacao?.coeficiente ?? null, incompleto: avaliacao?.incompleto ?? true
    };
}

function sexo(animal) {
    return animal.sexo || sexoDoTipo(animal);
}

async function simular(usuarioId, paiId, maeId) {
    const indice = await carregarIndice(usuarioId);
    const pai = indice.get(paiId);
    const mae = indice.get(maeId);
    if (!pai || !mae) return { status: 404, mensagem: "Animal não encontrado nesta conta." };
    if (paiId === maeId || sexo(pai) !== "Macho" || sexo(mae) !== "Fêmea") {
        return { status: 400, mensagem: "Selecione um macho e uma fêmea com sexo ou finalidade compatível." };
    }
    const cache = new Map();
    return {
        composicao: resumo(combinar(estimar(paiId, indice, cache), estimar(maeId, indice, cache))),
        parentesco: parentesco(paiId, maeId, indice),
        permiteInseminacao: pai.origem === "externo" && !mae.origem && acompanhaReproducao(mae),
        permiteCobertura: !pai.origem && !mae.origem && finalidadeAnimal(pai) === "reprodutor" && acompanhaReproducao(mae)
    };
}

module.exports = {
    validarComposicao, combinar, resumo, estimar, incluirRacasEstimadas, parentesco,
    carregarIndice, preverCria, composicao, simular
};
