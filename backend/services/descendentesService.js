const historicoDAO = require("../models/historicoDAO");
const matrizDAO = require("../models/matrizDAO");
const { dataCivilNoFuso } = require("../utils/pesagens");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { finalidadeAnimal, acompanhaReproducao } = require("../utils/tipoAnimal");
const { carregarIndice, estimar, resumo } = require("./cruzamentoService");
const { dataCivil, DIA_MS, pesagensPorAnimal, calcularIndicador } = require("./relatorioService");

function media(valores) {
    const validos = valores.filter(Number.isFinite);
    return {
        valor: validos.length ? validos.reduce((soma, valor) => soma + valor, 0) / validos.length : null,
        amostra: validos.length
    };
}

function identificar(animal) {
    return {
        id: String(animal._id), nome: animal.nome, ID: animal.ID, origem: animal.origem || "rebanho",
        sexo: animal.sexo, nascimento: animal.nascimento, precisaoNascimento: animal.precisaoNascimento
    };
}

// Peso de referência, sem extrapolar nem tomar o peso de cadastro como peso ao nascer.
function medirCria(animal, registros) {
    const nascimento = dataCivil(animal.nascimento);
    const pesagens = registros.filter(item => !nascimento || item.data >= animal.nascimento);
    const cria = {
        ...identificar(animal),
        desmama: animal.desmama || null,
        pesoInicial: null, peso205: null, interpolado: false,
        gmd: calcularIndicador("engorda", pesagens),
        primeira: pesagens[0]?.data, ultima: pesagens.at(-1)?.data
    };
    if (!nascimento || animal.precisaoNascimento === "estimado") return cria;

    let anterior;
    for (const item of pesagens) {
        const idade = (dataCivil(item.data) - nascimento) / DIA_MS;
        if (idade === 0) cria.pesoInicial = item.valor;
        if (idade < 175) continue;
        if (idade < 205) {
            anterior = { idade, peso: item.valor };
            continue;
        }
        if (idade === 205) cria.peso205 = item.valor;
        else if (idade <= 235 && anterior) {
            const fracao = (205 - anterior.idade) / (idade - anterior.idade);
            cria.peso205 = anterior.peso + (item.valor - anterior.peso) * fracao;
            cria.interpolado = true;
        }
        break;
    }
    return cria;
}

function comparar(grupos) {
    return [...grupos.values()].map(({ animal, crias, partos }) => {
        const intervalos = partos.slice(1).map((data, i) => (dataCivil(data) - dataCivil(partos[i])) / DIA_MS);
        return {
            ...identificar(animal), crias,
            machos: crias.filter(item => item.sexo === "Macho").length,
            femeas: crias.filter(item => item.sexo === "Fêmea").length,
            pesoInicial: media(crias.map(item => item.pesoInicial)),
            pesoDesmama: media(crias.map(item => item.desmama?.peso)),
            peso205: media(crias.map(item => item.peso205)),
            interpolados: crias.filter(item => item.interpolado).length,
            gmd: media(crias.map(item => item.gmd)),
            partos: partos.length, ultimoParto: partos.at(-1), intervalo: media(intervalos)
        };
    }).sort((a, b) => b.crias.length - a.crias.length || String(a.nome || "").localeCompare(b.nome || "", "pt-BR"));
}

// Cada animal tem o mesmo peso na média anual, inclusive quando a composição é parcial.
function evolucaoRacial(indice) {
    const anos = new Map();
    const cache = new Map();
    let semData = 0;
    for (const [id, animal] of indice) {
        if (animal.origem === "externo") continue;
        if (!dataCivil(animal.nascimento)) {
            semData++;
            continue;
        }
        const ano = animal.nascimento.slice(0, 4);
        if (!anos.has(ano)) anos.set(ano, { quantidade: 0, racas: new Map() });
        const grupo = anos.get(ano);
        grupo.quantidade++;
        for (const { raca, percentual } of estimar(id, indice, cache)) {
            const chave = raca.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
            if (!grupo.racas.has(chave)) grupo.racas.set(chave, { raca, percentual: 0 });
            grupo.racas.get(chave).percentual += percentual;
        }
    }
    const serie = [...anos].sort(([a], [b]) => a.localeCompare(b)).map(([ano, grupo]) => {
        const racas = [...grupo.racas.values()].map(item => ({
            raca: item.raca, percentual: item.percentual / grupo.quantidade
        })).sort((a, b) => b.percentual - a.percentual);
        return { ano, quantidade: grupo.quantidade, ...resumo(racas) };
    });
    return { semData, serie };
}

function montar(indice, pesagens, eventos, ano) {
    const pais = new Map();
    const maes = new Map();
    function grupo(mapa, id) {
        if (!mapa.has(id)) mapa.set(id, { animal: indice.get(id), crias: [], partos: [] });
        return mapa.get(id);
    }
    for (const [id, animal] of indice) {
        if (animal.origem === "externo") continue;
        if (finalidadeAnimal(animal) === "reprodutor") grupo(pais, id);
        if (acompanhaReproducao(animal)) grupo(maes, id);
        if (ano && animal.nascimento?.slice(0, 4) !== ano) continue;
        if (!animal.paiId && !animal.maeId) continue;
        const cria = medirCria(animal, pesagens.get(id) || []);
        if (indice.has(animal.paiId)) grupo(pais, animal.paiId).crias.push(cria);
        if (indice.has(animal.maeId)) grupo(maes, animal.maeId).crias.push(cria);
    }
    for (const evento of eventos) {
        const id = String(evento.matriz_id);
        if (indice.has(id) && (!ano || evento.data.startsWith(ano))) grupo(maes, id).partos.push(evento.data);
    }
    return { reprodutores: comparar(pais), matrizes: comparar(maes), evolucao: evolucaoRacial(indice) };
}

async function listar(usuarioId, { fuso = "UTC", ano = "" }) {
    let hoje;
    try {
        if (typeof fuso === "string" && fuso.length <= 80) hoje = dataCivilNoFuso(new Date(), fuso);
    } catch (erro) {
        if (!(erro instanceof RangeError)) throw erro;
    }
    if (!hoje) throw new ErroAplicacao(400, "Informe um fuso horário válido.");
    if (typeof ano !== "string" || (ano && (!/^\d{4}$/.test(ano) || ano === "0000" || ano > hoje.slice(0, 4)))) {
        throw new ErroAplicacao(400, "Informe um ano válido até o ano atual.", "ano");
    }

    const indice = await carregarIndice(usuarioId);
    const ids = [...indice].filter(([, animal]) => animal.origem !== "externo" && (animal.paiId || animal.maeId) &&
        (!ano || animal.nascimento?.slice(0, 4) === ano)).map(([id]) => id);
    const inicio = "0001-01-01";
    const [historico, eventos] = await Promise.all([
        ids.length ? historicoDAO.buscarPesagensDeAnimais(ids, usuarioId, dataCivil(inicio),
            new Date(+dataCivil(hoje) + 2 * DIA_MS)) : [],
        matrizDAO.listarPartos(usuarioId, hoje)
    ]);
    const pesagens = pesagensPorAnimal(historico, inicio, hoje, fuso);
    return { hoje, ano, ...montar(indice, pesagens, eventos, ano) };
}

module.exports = { listar, medirCria, montar, evolucaoRacial };
