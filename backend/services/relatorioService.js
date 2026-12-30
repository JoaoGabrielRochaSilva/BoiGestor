const { pesoDaPesagem } = require("../utils/pesagens");

const FINALIDADES = ["engorda", "leite", "reprodutor"];
const DIA_MS = 86_400_000;

function dataCivil(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
    const instante = new Date(valor);
    return Number.isFinite(+instante) && instante.toISOString().slice(0, 10) === valor ? instante : null;
}

function numero(valor, maximo, aceitarZero = false) {
    if (typeof valor !== "number" || !Number.isFinite(valor) || valor > maximo) return null;
    return (aceitarZero ? valor >= 0 : valor > 0) ? valor : null;
}

function metaValida(valor, finalidade) {
    if (valor === null) return true;
    const limites = { engorda: 100, leite: 10_000, reprodutor: 100_000 };
    return numero(valor, limites[finalidade]) !== null && valor === arredondarIndicador(valor, finalidade);
}

// Edições de raça, nome ou outros campos não acrescentam uma pesagem ao relatório.
function pesagensPorAnimal(historico, inicio, fim, fuso) {
    const porAnimal = new Map();
    const formatador = new Intl.DateTimeFormat("en-CA", {
        timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit"
    });
    for (const registro of historico) {
        const instante = new Date(registro.data_alteracao);
        if (!registro.data_alteracao || !Number.isFinite(+instante)) continue;

        const avulsa = !registro.dados_novos;
        const peso = pesoDaPesagem(registro);
        if (peso === null) continue;

        const iso = instante.toISOString();
        const meiaNoiteLegada = avulsa && iso.endsWith("T00:00:00.000Z");
        const data = dataCivil(registro.data_registro) ? registro.data_registro
            : meiaNoiteLegada ? iso.slice(0, 10) : formatador.format(instante);
        if (data < inicio || data > fim) continue;

        const id = registro.boi_id.toString();
        if (!porAnimal.has(id)) porAnimal.set(id, new Map());
        // Preserva a última pesagem válida do dia quando há múltiplos lançamentos.
        porAnimal.get(id).set(data, { data, valor: peso });
    }

    return new Map([...porAnimal].map(([id, dias]) => [
        id, [...dias.values()].sort((a, b) => a.data.localeCompare(b.data))
    ]));
}

function somar(valores) {
    return valores.reduce((total, valor) => total + valor, 0);
}

function agruparPorAlvo(registros) {
    const grupos = new Map();
    for (const registro of registros) {
        if (!grupos.has(registro.alvo_id)) grupos.set(registro.alvo_id, []);
        grupos.get(registro.alvo_id).push(registro);
    }
    return grupos;
}

function resumirTrato(registros) {
    const planejados = registros.filter(registro => registro.planejado !== null);
    const fornecidos = registros.filter(registro => registro.fornecido !== null);
    const comparaveis = registros.filter(registro => registro.planejado !== null && registro.fornecido !== null);
    return {
        lancamentos: registros.length,
        planejado: planejados.length ? somar(planejados.map(registro => registro.planejado)) : null,
        fornecido: fornecidos.length ? somar(fornecidos.map(registro => registro.fornecido)) : null,
        comparaveis: comparaveis.length,
        diferenca: comparaveis.length ? somar(comparaveis.map(registro => registro.fornecido - registro.planejado)) : null
    };
}

function calcularIndicador(finalidade, registros) {
    if (finalidade === "engorda") {
        if (registros.length < 2) return null;
        const primeiro = registros[0];
        const ultimo = registros.at(-1);
        const dias = (dataCivil(ultimo.data) - dataCivil(primeiro.data)) / DIA_MS;
        return (ultimo.valor - primeiro.valor) / dias;
    }
    if (!registros.length) return null;
    const total = somar(registros.map(registro => registro.valor));
    return finalidade === "leite" ? total / registros.length : total;
}

function arredondarIndicador(valor, finalidade) {
    const escala = finalidade === "engorda" ? 100 : finalidade === "leite" ? 10 : 1;
    return Math.round(valor * escala) / escala;
}

const situacoesMeta = {
    metaAtingida: "Meta atingida",
    abaixoDaMeta: "Abaixo da meta",
    semMeta: "Sem meta"
};

function avaliarDesempenho(animal, finalidade, medida, lote) {
    const meta = animal.meta ?? lote?.meta ?? null;
    const calculado = calcularIndicador(finalidade, medida);
    if (calculado === null) return { meta, indicador: null, categoria: "dadosInsuficientes" };

    const indicador = arredondarIndicador(calculado, finalidade);
    const categoria = meta === null ? "semMeta" : indicador >= meta ? "metaAtingida" : "abaixoDaMeta";
    return { meta, indicador, categoria };
}

function resumirMetas({ animais, lotes, pesagens, registros }) {
    const lotesPorId = new Map(lotes.map(lote => [lote.id, lote]));
    const medidasPorFinalidade = new Map([
        ["engorda", pesagens],
        ["leite", agruparPorAlvo(registros.filter(registro => registro.tipo === "leite"))],
        ["reprodutor", agruparPorAlvo(registros.filter(registro => registro.tipo === "reprodutor"))]
    ]);
    const resumo = new Map(FINALIDADES.map(finalidade => [
        finalidade, { finalidade, metaAtingida: 0, abaixoDaMeta: 0, semMeta: 0, dadosInsuficientes: 0 }
    ]));

    for (const animal of animais) {
        const grupo = resumo.get(animal.finalidade);
        if (!grupo) continue;

        const medidas = medidasPorFinalidade.get(animal.finalidade).get(animal.id) ?? [];
        const { categoria } = avaliarDesempenho(animal, animal.finalidade, medidas, lotesPorId.get(animal.loteId));
        grupo[categoria]++;
    }

    return [...resumo.values()];
}

function incluirCoberturas(registros, coberturas) {
    const vinculadas = new Map(coberturas.map(item => [item._id.reprodutor + "/" + item._id.data, item]));
    const resultado = registros.map(item => {
        if (item.tipo !== "reprodutor") return item;
        const chave = item.alvo_id + "/" + item.data;
        const total = vinculadas.get(chave)?.valor ?? 0;
        vinculadas.delete(chave);
        // Para dados legados, preserve a referência editável sem ocultar eventos nem somá-los duas vezes.
        return total > item.valor ? { ...item, valorManual: item.valor, valor: total } : item;
    });
    for (const { _id, valor } of vinculadas.values()) {
        resultado.push({
            alvo_id: _id.reprodutor.toString(), data: _id.data, tipo: "reprodutor", valor,
            observacao: "Coberturas vinculadas no relatório de matrizes."
        });
    }
    return resultado.sort((a, b) => a.data.localeCompare(b.data));
}

// As coberturas derivadas de eventos não possuem um lançamento manual para editar.
function referenciaRegistro(item) {
    return item._id ? { id: item._id.toString(), revisao: item.revisao ?? 0, alvoId: item.alvo_id, tipo: item.tipo } : {};
}

function montarRelatorio({ animais, lotes, finalidade, pesagens, registros, detalhes }) {
    const medidas = agruparPorAlvo(registros.filter(registro => registro.tipo === finalidade));
    const tratoAnimal = agruparPorAlvo(registros.filter(registro => registro.tipo === "trato_animal"));
    const lotesPorId = new Map(lotes.map(lote => [lote.id, lote]));
    const seriePorDia = new Map();
    const linhas = animais.map(animal => {
        const medida = finalidade === "engorda"
            ? pesagens.get(animal.id) ?? []
            : (medidas.get(animal.id) ?? []).map(item => ({
                ...referenciaRegistro(item), data: item.data, valor: item.valor, observacao: item.observacao,
                ...(item.valorManual !== undefined ? { valorManual: item.valorManual } : {})
            }));
        for (const { data, valor } of medida) {
            const ponto = seriePorDia.get(data) ?? { data, total: 0, animais: 0 };
            ponto.total += valor;
            ponto.animais++;
            seriePorDia.set(data, ponto);
        }

        const lote = lotesPorId.get(animal.loteId);
        const { meta, indicador, categoria } = avaliarDesempenho(animal, finalidade, medida, lote);
        const situacao = situacoesMeta[categoria] ?? (finalidade === "engorda" ? "Pesagem insuficiente" : "Sem lançamentos");
        const individual = tratoAnimal.get(animal.id) ?? [];
        return {
            ...animal,
            meta,
            metaOrigem: animal.meta !== null ? "Animal" : lote?.meta != null ? "Lote" : null,
            dieta: animal.dieta || lote?.dieta || "",
            dietaOrigem: animal.dieta ? "Individual" : lote?.dieta ? "Lote" : null,
            indicador,
            situacao,
            registros: medida.length,
            primeira: medida[0] ?? null,
            ultima: medida.at(-1) ?? null,
            trato: resumirTrato(individual),
            ...(detalhes ? {
                medidas: medida,
                tratoIndividual: individual.map(item => ({
                    ...referenciaRegistro(item), data: item.data, planejado: item.planejado,
                    fornecido: item.fornecido, observacao: item.observacao
                }))
            } : {})
        };
    });

    const indicadores = linhas.filter(linha => linha.indicador !== null).map(linha => linha.indicador);
    const total = somar(indicadores);
    return {
        linhas,
        cobertura: indicadores.length,
        indicador: indicadores.length ? (finalidade === "reprodutor" ? total : total / indicadores.length) : null,
        serie: [...seriePorDia.values()].sort((a, b) => a.data.localeCompare(b.data)).map(ponto => ({
            data: ponto.data,
            animais: ponto.animais,
            valor: finalidade === "reprodutor" ? ponto.total : ponto.total / ponto.animais
        })),
        tratoLote: resumirTrato(registros.filter(registro => registro.tipo === "trato_lote"))
    };
}

module.exports = {
    referenciaRegistro, calcularIndicador, FINALIDADES, DIA_MS, dataCivil, numero, metaValida,
    pesagensPorAnimal, montarRelatorio, resumirMetas, incluirCoberturas
};
