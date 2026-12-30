const { ObjectId } = require("mongodb");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const rebanhoService = require("./rebanhoService");
const historicoDAO = require("../models/historicoDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { dataAteHoje } = require("./validacaoGenealogia");
const lactacao = require("./lactacaoService");
const matrizService = require("./matrizService");
const matrizDAO = require("../models/matrizDAO");
const { finalidadeAnimal } = require("../utils/tipoAnimal");
const { dataCivilNoFuso } = require("../utils/pesagens");
const {
    referenciaRegistro, FINALIDADES, DIA_MS, dataCivil, numero, metaValida, pesagensPorAnimal, montarRelatorio, resumirMetas, incluirCoberturas
} = require("../services/relatorioService");

function idValido(valor) {
    return typeof valor === "string" && ObjectId.isValid(valor);
}

function texto(valor, limite) {
    if (typeof valor !== "string") return null;
    const limpo = valor.trim();
    return limpo.length <= limite ? limpo : null;
}

function formatarAnimal(animal) {
    const finalidade = finalidadeAnimal(animal);
    const perfil = animal.relatorio?.finalidade === finalidade ? animal.relatorio : null;
    return {
        id: animal._id.toString(),
        identificacao: animal.ID,
        nome: animal.nome,
        nascimento: animal.nascimento,
        raca: animal.raca,
        racaEstimada: animal.racaEstimada,
        tipo: animal.tipo,
        finalidade,
        ...(finalidade === "leite" ? { acompanhaReproducao: animal.acompanhar_reproducao === true } : {}),
        loteId: perfil?.lote_id?.toString() ?? null,
        revisaoPerfil: animal.revisaoPerfil ?? 0,
        meta: perfil?.meta ?? null,
        dieta: perfil?.dieta ?? ""
    };
}

function formatarLote(lote) {
    const { _id, finalidade, nome, dieta, meta } = lote;
    return { id: _id.toString(), revisao: lote.revisao ?? 0, finalidade, nome, dieta, meta };
}

async function opcoes(usuarioId) {
    const [animais, lotes] = await Promise.all([rebanhoService.listar(usuarioId), relatorioDAO.listarLotes(usuarioId)]);
    return { animais: animais.map(formatarAnimal), lotes: lotes.filter(lote => FINALIDADES.includes(lote.finalidade)).map(formatarLote) };
}


function buscarPesagensDoPeriodo(usuarioId, ids, primeiroDia, ultimoDia) {
    if (!ids.length) return [];
    // Um dia de margem em cada ponta cobre a conversão dos registros legados para o fuso local.
    return historicoDAO.buscarPesagensDeAnimais(
        ids, usuarioId, new Date(+primeiroDia - DIA_MS), new Date(+ultimoDia + 2 * DIA_MS)
    );
}

function buscarCoberturas(usuarioId, ids, inicio, fim) {
    return ids.length ? matrizDAO.listarCoberturas(usuarioId, ids.map(id => new ObjectId(id)), inicio, fim) : [];
}

async function metas(usuarioId, filtros) {
    const { fuso = "UTC" } = filtros;
    if (typeof fuso !== "string" || fuso.length > 80) throw new ErroAplicacao(400, "Informe um fuso horário válido.");

    let fim;
    try {
        fim = dataCivilNoFuso(new Date(), fuso);
    } catch (erro) {
        if (!(erro instanceof RangeError)) throw erro;
        throw new ErroAplicacao(400, "Informe um fuso horário válido.");
    }

    const ultimoDia = dataCivil(fim);
    const primeiroDia = new Date(+ultimoDia - 29 * DIA_MS);
    const inicio = primeiroDia.toISOString().slice(0, 10);
    const { animais, lotes } = await opcoes(usuarioId);
    const idsEngorda = animais.filter(animal => animal.finalidade === "engorda").map(animal => animal.id);
    const idsMedicoes = animais.filter(animal => ["leite", "reprodutor"].includes(animal.finalidade)).map(animal => animal.id);
    const idsReprodutores = animais.filter(animal => animal.finalidade === "reprodutor").map(animal => animal.id);
    const [historico, medicoes, coberturas] = await Promise.all([
        buscarPesagensDoPeriodo(usuarioId, idsEngorda, primeiroDia, ultimoDia),
        idsMedicoes.length ? relatorioDAO.listarMedicoes(usuarioId, idsMedicoes, inicio, fim) : [],
        buscarCoberturas(usuarioId, idsReprodutores, inicio, fim)
    ]);
    const pesagens = pesagensPorAnimal(historico, inicio, fim, fuso);
    const registros = incluirCoberturas(medicoes, coberturas);
    return { inicio, fim, grupos: resumirMetas({ animais, lotes, pesagens, registros }) };
}

async function listar(usuarioId, filtros) {
    const { finalidade, inicio, fim, lote: filtroLote, animal: filtroAnimal, fuso = "UTC" } = filtros;
    const primeiroDia = dataCivil(inicio);
    const ultimoDia = dataCivil(fim);
    if (!FINALIDADES.includes(finalidade) || !primeiroDia || !ultimoDia ||
        primeiroDia > ultimoDia || ultimoDia - primeiroDia >= 366 * DIA_MS) {
        throw new ErroAplicacao(400, "Informe uma finalidade e um período válido de até 366 dias.");
    }
    if ((filtroLote !== undefined && !idValido(filtroLote)) ||
        (filtroAnimal !== undefined && !idValido(filtroAnimal)) ||
        typeof fuso !== "string" || fuso.length > 80) {
        throw new ErroAplicacao(400, "Confira os filtros do relatório.");
    }
    try {
        new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
    } catch {
        throw new ErroAplicacao(400, "Informe um fuso horário válido.");
    }

    const lote = filtroLote?.toLowerCase();
    const animal = filtroAnimal?.toLowerCase();
    const dados = await opcoes(usuarioId);
    const lotes = dados.lotes.filter(item => item.finalidade === finalidade && (!lote || item.id === lote));
    if (lote && !lotes.length) throw new ErroAplicacao(404, "Lote não encontrado para esta finalidade.");

    const animais = dados.animais.filter(item =>
        item.finalidade === finalidade && (!lote || item.loteId === lote) && (!animal || item.id === animal)
    );
    if (animal && !animais.length) throw new ErroAplicacao(404, "Animal não encontrado para esta finalidade.");
    const idsAnimais = animais.map(item => item.id);
    const idsLotes = animal
        ? lotes.filter(item => item.id === animais[0].loteId).map(item => item.id)
        : lotes.map(item => item.id);

    const [lancamentos, historico, coberturas] = await Promise.all([
        relatorioDAO.listarRegistros(usuarioId, idsAnimais, idsLotes, inicio, fim, finalidade),
        finalidade === "engorda" ? buscarPesagensDoPeriodo(usuarioId, idsAnimais, primeiroDia, ultimoDia) : [],
        finalidade === "reprodutor" ? buscarCoberturas(usuarioId, idsAnimais, inicio, fim) : []
    ]);
    const registros = finalidade === "reprodutor" ? incluirCoberturas(lancamentos, coberturas) : lancamentos;
    const pesagens = pesagensPorAnimal(historico, inicio, fim, fuso);
    const relatorio = montarRelatorio({ animais, lotes, finalidade, pesagens, registros, detalhes: Boolean(animal) });
    if (finalidade === "leite") {
        const [eventos, medicoes] = await Promise.all([
            animais.length ? matrizDAO.listar(usuarioId, idsAnimais.map(id => new ObjectId(id)), fim) : [],
            animal ? relatorioDAO.listarLeite(usuarioId, animal, fim) : undefined
        ]);
        await matrizService.incluirLactacoes(usuarioId, relatorio.linhas, fim, eventos, medicoes);
        relatorio.lactacao = lactacao.indicadores(relatorio.linhas, fim);
    }
    if (!animal) {
        relatorio.tratoLoteRegistros = registros.filter(item => item.tipo === "trato_lote").map(
            item => ({
                ...referenciaRegistro(item), loteId: item.alvo_id, data: item.data,
                planejado: item.planejado, fornecido: item.fornecido, observacao: item.observacao
            })
        );
    }
    return relatorio;
}

function salvarPerfil(usuarioId, id, corpo) {
    return executarTransacao(session => atualizarPerfil(usuarioId, id, corpo, session));
}

async function atualizarPerfil(usuarioId, id, corpo, session) {
    const { finalidade: finalidadeEnviada, loteId = null, meta = null, dieta = "", revisao } = corpo ?? {};
    const dietaValidada = texto(dieta, 160);
    if (!idValido(id) || dietaValidada === null || (loteId !== null && !idValido(loteId))) {
        throw new ErroAplicacao(400, "Confira o animal, o lote e a dieta.");
    }

    const animal = await boiDAO.buscarPorId(id, usuarioId, session);
    if (!animal) throw new ErroAplicacao(404, "Animal não encontrado.");
    const finalidade = finalidadeAnimal(animal);
    if (!finalidade || (finalidadeEnviada !== undefined && finalidadeEnviada !== finalidade)) {
        throw new ErroAplicacao(400, "A finalidade deve corresponder ao tipo cadastrado do animal.");
    }
    if (!metaValida(meta, finalidade)) throw new ErroAplicacao(400, "Confira a meta do animal.", "meta");
    if (revisao !== (animal.revisaoPerfil ?? 0)) {
        throw new ErroAplicacao(409, "O perfil de desempenho mudou. Atualize o relatório e reabra a configuração do animal.");
    }
    const lote = loteId && await relatorioDAO.reservarLote(new ObjectId(loteId), usuarioId, session);
    if (loteId && (!lote || lote.finalidade !== finalidade)) {
        throw new ErroAplicacao(404, "Lote não encontrado para esta finalidade.");
    }
    const perfil = { finalidade, lote_id: lote ? lote._id : null, meta, dieta: dietaValidada };
    const resultado = await boiDAO.salvarPerfilRelatorio(animal._id, usuarioId, animal.tipo, perfil, session);
    if (!resultado.matchedCount) throw new ErroAplicacao(409, "O cadastro do animal mudou. Recarregue o relatório.");
    return { success: true };
}

async function salvarLote(usuarioId, corpo) {
    const { loteId = null, finalidade, nome, dieta = "", meta = null } = corpo ?? {};
    const nomeValidado = texto(nome, 80);
    const dietaValidada = texto(dieta, 160);
    const { revisao } = corpo ?? {};
    if (revisao !== undefined && (!Number.isSafeInteger(revisao) || revisao < 0)) {
        throw new ErroAplicacao(400, "Versão do lote inválida.");
    }
    if ((!FINALIDADES.includes(finalidade) && !(finalidade === "matriz" && loteId)) || !nomeValidado || dietaValidada === null ||
        !metaValida(meta, finalidade) || (loteId !== null && !idValido(loteId))) {
        throw new ErroAplicacao(400, "Informe o nome, a finalidade e uma meta válida para o lote.");
    }
    if (loteId && revisao === undefined) throw new ErroAplicacao(409, "Atualize o relatório para carregar a versão do lote.");
    const status = await relatorioDAO.salvarLote(usuarioId, loteId ? new ObjectId(loteId) : null, {
        finalidade, nome: nomeValidado, chave: nomeValidado.normalize("NFC").toLowerCase(),
        dieta: finalidade === "matriz" ? "" : dietaValidada, meta: finalidade === "matriz" ? null : meta
    }, revisao);
    if (status === "desatualizado") throw new ErroAplicacao(409, "O lote mudou. Atualize o relatório antes de salvar.");
    if (status === "inexistente") throw new ErroAplicacao(404, "Lote não encontrado para esta finalidade.");
    if (status === "duplicado") throw new ErroAplicacao(409, "Já existe um lote com esse nome para esta finalidade.", "nome");
    return { success: true };
}

async function salvarRegistro(usuarioId, corpo, registroId) {
    const { tipo, alvoId, data, valor, planejado = null, fornecido = null, observacao = "" } = corpo ?? {};
    const observacaoValidada = texto(observacao, 300);
    if (!["leite", "reprodutor", "trato_animal", "trato_lote"].includes(tipo) ||
        !idValido(alvoId) || !dataCivil(data) || observacaoValidada === null) {
        throw new ErroAplicacao(400, "Confira o tipo, o animal ou lote e a data do lançamento.");
    }

    const trato = tipo === "trato_animal" || tipo === "trato_lote";
    if ((!trato || fornecido !== null) && !dataAteHoje(data, corpo.fuso)) {
        throw new ErroAplicacao(400, trato
            ? "Para datas futuras, informe apenas a quantidade planejada."
            : "Informe uma data de produção ou cobertura até hoje.", "data");
    }
    if (trato) {
        const invalido = Object.entries({ planejado, fornecido })
            .find(([, valor]) => valor !== null && numero(valor, 1_000_000, true) === null);
        if (invalido || (planejado === null && fornecido === null)) {
            throw new ErroAplicacao(400, "Informe a quantidade planejada ou fornecida em kg.", invalido?.[0] ?? "planejado");
        }
    } else if (numero(valor, tipo === "leite" ? 10_000 : 1000, true) === null ||
        (tipo === "reprodutor" && !Number.isInteger(valor))) {
        throw new ErroAplicacao(400, "Informe um total diário válido.", "valor");
    }

    const dados = {
        tipo, alvo_id: alvoId.toLowerCase(), data, observacao: observacaoValidada,
        ...(trato ? { planejado, fornecido } : { valor })
    };
    try {
        await executarTransacao(async session => {
            const anterior = registroId && await obterRegistro(usuarioId, registroId, corpo.revisao, session);
            if (anterior && anterior.tipo !== tipo) throw new ErroAplicacao(400, "Mantenha o tipo do lançamento.");
            if (anterior && trato) {
                // Só um campo enviado explicitamente pode limpar o valor na edição.
                if (corpo.planejado === undefined) dados.planejado = anterior.planejado ?? null;
                if (corpo.fornecido === undefined) dados.fornecido = anterior.fornecido ?? null;
                if (corpo.observacao === undefined) dados.observacao = anterior.observacao ?? "";
                if (dados.fornecido !== null && !dataAteHoje(data, corpo.fuso)) {
                    throw new ErroAplicacao(400, "Para datas futuras, informe apenas a quantidade planejada.", "data");
                }
            }
            if (tipo === "trato_lote") {
                const lote = await relatorioDAO.reservarLote(new ObjectId(alvoId), usuarioId, session);
                if (!lote || !FINALIDADES.includes(lote.finalidade)) throw new ErroAplicacao(404, "Lote não encontrado.");
            } else {
                const animal = await boiDAO.buscarPorId(alvoId, usuarioId, session);
                if (!animal) throw new ErroAplicacao(404, "Animal não encontrado.");
                const finalidade = finalidadeAnimal(animal);
                if (!FINALIDADES.includes(finalidade) || (!trato && finalidade !== tipo)) {
                    throw new ErroAplicacao(400, "O lançamento não corresponde à finalidade do animal.");
                }
                if (animal.nascimento && tipo === "reprodutor" && data <= animal.nascimento) {
                    throw new ErroAplicacao(400, "A cobertura deve ocorrer após o nascimento do reprodutor.", "data");
                }
                if (animal.nascimento && trato && data < animal.nascimento) {
                    throw new ErroAplicacao(400, "O trato não pode ser anterior ao nascimento.", "data");
                }
                if (tipo === "leite") await lactacao.validarMedicao(usuarioId, animal, data, session);
                if (tipo === "reprodutor") {
                    const vinculadas = await matrizDAO.contarCoberturas(usuarioId, animal._id, data, session);
                    if (valor < vinculadas) {
                        throw new ErroAplicacao(409, `O total do dia deve incluir as coberturas registradas em Matrizes. Informe pelo menos ${vinculadas}.`, "valor");
                    }
                }
                await boiDAO.registrarVinculos([animal._id], usuarioId, session);
            }
            await relatorioDAO.salvarRegistro(usuarioId, dados, session, anterior?._id);
        });
    } catch (erro) {
        if (erro.code === 11000) {
            throw new ErroAplicacao(409, "Já existe um lançamento nessa data. Abra o histórico e edite o registro existente.", "data");
        }
        throw erro;
    }
    return { success: true };
}

async function obterRegistro(usuarioId, id, revisao, session) {
    if (!idValido(id)) throw new ErroAplicacao(400, "Identificação de lançamento inválida.");
    const registro = await relatorioDAO.buscarRegistro(new ObjectId(id), usuarioId, session);
    if (!registro) throw new ErroAplicacao(404, "Lançamento não encontrado.");
    if (revisao !== (registro.revisao ?? 0)) throw new ErroAplicacao(409, "O lançamento mudou. Atualize o relatório.");
    if (registro.tipo !== "trato_lote") {
        // A saída e as edições disputam a mesma escrita, inclusive em transferências.
        const origem = await boiDAO.registrarVinculos([new ObjectId(registro.alvo_id)], usuarioId, session);
        if (!origem.matchedCount) throw new ErroAplicacao(409, "O animal já saiu do rebanho. Seu histórico está preservado.");
    }
    return registro;
}

function removerRegistro(usuarioId, id, revisao) {
    return executarTransacao(async session => {
        const anterior = await obterRegistro(usuarioId, id, revisao, session);
        await relatorioDAO.removerRegistro(anterior._id, usuarioId, session);
        return { success: true };
    });
}

function removerLote(usuarioId, id, revisao) {
    if (!idValido(id)) throw new ErroAplicacao(400, "Identificação de lote inválida.");
    return executarTransacao(async session => {
        const lote = await relatorioDAO.buscarLote(new ObjectId(id), usuarioId, session);
        if (!lote) throw new ErroAplicacao(404, "Lote não encontrado.");
        if (revisao !== (lote.revisao ?? 0)) throw new ErroAplicacao(409, "O lote mudou. Atualize o relatório.");
        if (await boiDAO.temVinculoLote(lote._id, usuarioId, session)) {
            throw new ErroAplicacao(409, "Transfira ou desvincule os animais antes de excluir este lote.");
        }
        if (await relatorioDAO.temTrato(lote._id, usuarioId, session)) {
            throw new ErroAplicacao(409, "Este lote possui lançamentos de trato. Confira o histórico antes de excluí-lo.");
        }
        await relatorioDAO.removerLote(lote._id, usuarioId, session);
        return { success: true };
    });
}

module.exports = { opcoes, metas, listar, salvarPerfil, salvarLote, salvarRegistro, removerRegistro, removerLote };
