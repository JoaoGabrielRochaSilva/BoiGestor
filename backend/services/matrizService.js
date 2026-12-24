const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const matrizDAO = require("../models/matrizDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { acompanhaReproducao, finalidadeAnimal } = require("../utils/tipoAnimal");
const { DIA_MS, dataCivil } = require("./relatorioService");

const matrizIndisponivel = { status: 404, mensagem: "Matriz não encontrada ou sem acompanhamento reprodutivo." };
const loteInvalido = { status: 404, mensagem: "Lote de matrizes não encontrado." };
const tipos = ["cobertura", "diagnostico", "parto"];

function diaAdiante(data, dias) {
    return new Date(+dataCivil(data) + dias * DIA_MS).toISOString().slice(0, 10);
}

function ficha(animal) {
    return {
        id: animal._id.toString(), nome: animal.nome, identificacao: animal.ID, raca: animal.raca,
        loteId: animal.lote_matrizes_id?.toString() ?? null
    };
}

function eventoPublico(doc) {
    return {
        id: doc._id.toString(), tipo: doc.tipo, data: doc.data, metodo: doc.metodo,
        resultado: doc.resultado, partoPrevisto: doc.parto_previsto, crias: doc.crias,
        reprodutorId: doc.reprodutor_id?.toString() ?? null,
        reprodutor: doc.reprodutor_nome, observacao: doc.observacao
    };
}

function situacaoDaMatriz(eventos) {
    let situacao = "semRegistros";
    let partoPrevisto = null;
    for (const evento of eventos) {
        if (evento.tipo === "parto") {
            situacao = "partoRegistrado";
            partoPrevisto = null;
        } else if (evento.tipo === "cobertura") {
            situacao = "aguardandoDiagnostico";
            partoPrevisto = null;
        } else if (evento.resultado === "negativa") {
            situacao = "naoPrenha";
            partoPrevisto = null;
        } else {
            situacao = "prenhezConfirmada";
            partoPrevisto = evento.parto_previsto ?? partoPrevisto;
        }
    }
    return { situacao, partoPrevisto };
}

function montarRelatorio(animais, eventos, inicio, fim) {
    const porMatriz = new Map(animais.map(animal => [animal.id, []]));
    const totais = { cobertura: 0, diagnostico: 0, parto: 0 };

    for (const evento of eventos) {
        const lista = porMatriz.get(evento.matriz_id.toString());
        if (!lista || evento.data > fim) continue;
        lista.push(evento);
        if (evento.data >= inicio) totais[evento.tipo]++;
    }

    const linhas = animais.map(animal => {
        const historico = porMatriz.get(animal.id);
        const ultimo = historico.at(-1);
        return {
            ...animal, ...situacaoDaMatriz(historico),
            ultimoEvento: ultimo ? { tipo: ultimo.tipo, data: ultimo.data, metodo: ultimo.metodo } : null
        };
    });
    const agenda = { inicio: diaAdiante(fim, 1), fim: diaAdiante(fim, 30) };
    const partosPrevistos = linhas.filter(linha =>
        linha.partoPrevisto && linha.partoPrevisto >= agenda.inicio && linha.partoPrevisto <= agenda.fim
    ).map(({ id, nome, identificacao, partoPrevisto }) => ({ id, nome, identificacao, partoPrevisto }))
        .sort((a, b) => a.partoPrevisto.localeCompare(b.partoPrevisto) || a.nome.localeCompare(b.nome, "pt-BR"));
    return { linhas, totais, agenda, partosPrevistos };
}

async function carregarOpcoes(usuarioId) {
    const [animais, lotes] = await Promise.all([boiDAO.listar(usuarioId), relatorioDAO.listarLotes(usuarioId, "matriz")]);
    return {
        matrizes: animais.filter(acompanhaReproducao).map(ficha),
        reprodutores: animais.filter(animal => finalidadeAnimal(animal) === "reprodutor").map(ficha),
        lotes: lotes.map(lote => ({ id: lote._id.toString(), nome: lote.nome }))
    };
}

async function listar(usuarioId, inicio, fim, loteId) {
    const { matrizes, lotes } = await carregarOpcoes(usuarioId);
    if (loteId && !lotes.some(lote => lote.id === loteId)) return loteInvalido;

    const animais = loteId ? matrizes.filter(animal => animal.loteId === loteId) : matrizes;
    const eventos = animais.length
        ? await matrizDAO.listar(usuarioId, animais.map(animal => new ObjectId(animal.id)), fim) : [];
    return montarRelatorio(animais, eventos, inicio, fim);
}

async function detalhe(usuarioId, id, ate) {
    const animal = await boiDAO.buscarPorId(id, usuarioId);
    if (!animal || !acompanhaReproducao(animal)) return matrizIndisponivel;

    const eventos = await matrizDAO.listar(usuarioId, [animal._id], ate);
    return { animal: ficha(animal), ...situacaoDaMatriz(eventos), eventos: eventos.reverse().map(eventoPublico) };
}

async function cadastrarLote(usuarioId, nome) {
    const estado = await relatorioDAO.salvarLote(usuarioId, null, {
        finalidade: "matriz", nome, chave: nome.normalize("NFC").toLowerCase(), dieta: "", meta: null
    });
    return estado === "duplicado" ? { status: 409, mensagem: "Já existe um lote de matrizes com esse nome.", campo: "nome" } : {};
}

function vincularLote(usuarioId, id, loteId) {
    return executarTransacao(async session => {
        const animal = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!animal || !acompanhaReproducao(animal)) return matrizIndisponivel;
        const lote = loteId && await relatorioDAO.buscarLote(loteId, usuarioId, session);
        if (loteId && lote?.finalidade !== "matriz") return loteInvalido;

        await boiDAO.registrarVinculos([animal._id], usuarioId, session, { lote_matrizes_id: lote?._id ?? null });
        return {};
    });
}

function cicloValido(eventos) {
    let prenhe = false;
    for (const evento of eventos) {
        if (evento.tipo === "cobertura" && prenhe) return false;
        if (evento.tipo === "diagnostico") prenhe = evento.resultado === "confirmada";
        if (evento.tipo === "parto") prenhe = false;
    }
    return true;
}

async function salvarEvento(usuarioId, id, dados, eventoId) {
    const identificador = eventoId ?? new ObjectId();
    try {
        return await executarTransacao(async session => {
            const matriz = await boiDAO.buscarPorId(id, usuarioId, session);
            if (!matriz || !acompanhaReproducao(matriz)) return matrizIndisponivel;

            const historico = await matrizDAO.listar(usuarioId, [matriz._id], null, session);
            const anterior = eventoId && historico.find(item => item._id.equals(eventoId));
            if (eventoId && !anterior) return { status: 404, mensagem: "Lançamento reprodutivo não encontrado." };

            let nomeReprodutor = null;
            const animaisVinculados = [matriz._id];
            if (dados.reprodutor_id) {
                const reprodutor = await boiDAO.buscarPorId(dados.reprodutor_id, usuarioId, session);
                if (reprodutor && finalidadeAnimal(reprodutor) === "reprodutor") {
                    nomeReprodutor = reprodutor.nome;
                    animaisVinculados.push(reprodutor._id);
                } else if (anterior?.reprodutor_id?.equals(dados.reprodutor_id)) {
                    nomeReprodutor = anterior.reprodutor_nome;
                } else {
                    return { status: 404, mensagem: "Reprodutor não encontrado no seu rebanho." };
                }
            }

            const registro = {
                ...dados, _id: identificador, usuario_id: usuarioId, matriz_id: matriz._id, reprodutor_nome: nomeReprodutor
            };
            const outros = historico.filter(item => !item._id.equals(identificador));
            if (outros.some(item => item.data === dados.data && item.tipo === dados.tipo)) {
                return { status: 409, mensagem: "Já existe um lançamento desse tipo na data. Edite-o na linha do tempo.", campo: "data" };
            }
            const ordenados = [...outros, registro].sort((a, b) =>
                a.data.localeCompare(b.data) || a._id.toString().localeCompare(b._id.toString()));
            if (!cicloValido(ordenados)) {
                return {
                    status: 409,
                    mensagem: "Há uma prenhez confirmada nesse ciclo. Confira o diagnóstico ou o parto antes de registrar outra cobertura.",
                    campo: "data"
                };
            }

            await boiDAO.registrarVinculos(animaisVinculados, usuarioId, session);
            const { _id, ...campos } = registro;
            await matrizDAO.salvar(eventoId ? campos : registro, eventoId, session);
            return { evento: eventoPublico(registro) };
        });
    } catch (erro) {
        if (erro.code === 11000) {
            return { status: 409, mensagem: "Já existe um lançamento desse tipo na data. Edite-o na linha do tempo.", campo: "data" };
        }
        throw erro;
    }
}

module.exports = { tipos, montarRelatorio, situacaoDaMatriz, carregarOpcoes, listar, detalhe, cadastrarLote, vincularLote, salvarEvento };
