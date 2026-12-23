const { ObjectId } = require("mongodb");
const { responderErro } = require("../middlewares/erros");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const relatorioDAO = require("../models/relatorioDAO");
const {
    FINALIDADES, DIA_MS, dataCivil, numero, metaValida, finalidadeAnimal, pesagensPorAnimal, montarRelatorio
} = require("../services/relatorioService");

function texto(valor, limite) {
    if (typeof valor !== "string") return null;
    const limpo = valor.trim();
    return limpo.length <= limite ? limpo : null;
}

function formatarAnimal(animal) {
    return {
        id: animal._id.toString(),
        identificacao: animal.ID,
        nome: animal.nome,
        tipo: animal.tipo,
        finalidade: finalidadeAnimal(animal),
        loteId: animal.relatorio?.lote_id?.toString() ?? null,
        meta: animal.relatorio?.meta ?? null,
        dieta: animal.relatorio?.dieta ?? ""
    };
}

function formatarLote(lote) {
    const { _id, finalidade, nome, dieta, meta } = lote;
    return { id: _id.toString(), finalidade, nome, dieta, meta };
}

async function carregarOpcoes(usuarioId) {
    const [animais, lotes] = await Promise.all([boiDAO.listar(usuarioId), relatorioDAO.listarLotes(usuarioId)]);
    return { animais: animais.map(formatarAnimal), lotes: lotes.map(formatarLote) };
}

async function opcoes(req, res) {
    return res.json(await carregarOpcoes(req.usuarioId));
}

async function listar(req, res) {
    const { finalidade, inicio, fim, lote, animal, fuso = "UTC" } = req.query;
    const primeiroDia = dataCivil(inicio);
    const ultimoDia = dataCivil(fim);
    if (!FINALIDADES.includes(finalidade) || !primeiroDia || !ultimoDia ||
        primeiroDia > ultimoDia || ultimoDia - primeiroDia >= 366 * DIA_MS) {
        return responderErro(res, 400, "Informe uma finalidade e um período válido de até 366 dias.");
    }
    if ((lote !== undefined && !ObjectId.isValid(lote)) ||
        (animal !== undefined && !ObjectId.isValid(animal)) ||
        typeof fuso !== "string" || fuso.length > 80) {
        return responderErro(res, 400, "Confira os filtros do relatório.");
    }
    try {
        new Intl.DateTimeFormat("pt-BR", { timeZone: fuso });
    } catch {
        return responderErro(res, 400, "Informe um fuso horário válido.");
    }

    const dados = await carregarOpcoes(req.usuarioId);
    const lotes = dados.lotes.filter(item => item.finalidade === finalidade && (!lote || item.id === lote));
    if (lote && !lotes.length) return responderErro(res, 404, "Lote não encontrado para esta finalidade.");

    const animais = dados.animais.filter(item =>
        item.finalidade === finalidade && (!lote || item.loteId === lote) && (!animal || item.id === animal)
    );
    if (animal && !animais.length) return responderErro(res, 404, "Animal não encontrado para esta finalidade.");
    const idsAnimais = animais.map(item => item.id);
    const idsLotes = animal
        ? lotes.filter(item => item.id === animais[0].loteId).map(item => item.id)
        : lotes.map(item => item.id);

    const [registros, historico] = await Promise.all([
        relatorioDAO.listarRegistros(req.usuarioId, idsAnimais, idsLotes, inicio, fim, finalidade),
        finalidade === "engorda" && idsAnimais.length
            // A margem de um dia cobre a conversão para o fuso local das edições automáticas.
            ? historicoDAO.buscarPesagensDeAnimais(
                idsAnimais, req.usuarioId, new Date(+primeiroDia - DIA_MS), new Date(+ultimoDia + 2 * DIA_MS)
            )
            : []
    ]);
    const pesagens = pesagensPorAnimal(historico, inicio, fim, fuso);
    const relatorio = montarRelatorio({ animais, lotes, finalidade, pesagens, registros, detalhes: Boolean(animal) });
    if (lote && !animal) {
        relatorio.tratoLoteRegistros = registros.filter(item => item.tipo === "trato_lote").map(
            ({ data, planejado, fornecido, observacao }) => ({ data, planejado, fornecido, observacao })
        );
    }
    return res.json(relatorio);
}

async function salvarPerfil(req, res) {
    const { id } = req.params;
    const { finalidade, loteId = null, meta = null, dieta = "" } = req.body ?? {};
    const dietaValidada = texto(dieta, 160);
    if (!ObjectId.isValid(id) || !FINALIDADES.includes(finalidade) || dietaValidada === null ||
        !metaValida(meta, finalidade) || (loteId !== null && !ObjectId.isValid(loteId))) {
        return responderErro(res, 400, "Confira a finalidade, o lote, a dieta e a meta do animal.");
    }
    const lote = loteId && await relatorioDAO.buscarLote(new ObjectId(loteId), req.usuarioId);
    if (loteId && (!lote || lote.finalidade !== finalidade)) {
        return responderErro(res, 404, "Lote não encontrado para esta finalidade.");
    }
    const resultado = await boiDAO.atualizar(id, req.usuarioId, {
        relatorio: { finalidade, lote_id: lote ? lote._id : null, meta, dieta: dietaValidada }
    });
    if (!resultado.matchedCount) return responderErro(res, 404, "Animal não encontrado.");
    return res.json({ success: true });
}

async function salvarLote(req, res) {
    const { loteId = null, finalidade, nome, dieta = "", meta = null } = req.body ?? {};
    const nomeValidado = texto(nome, 80);
    const dietaValidada = texto(dieta, 160);
    if (!FINALIDADES.includes(finalidade) || !nomeValidado || dietaValidada === null ||
        !metaValida(meta, finalidade) || (loteId !== null && !ObjectId.isValid(loteId))) {
        return responderErro(res, 400, "Informe o nome, a finalidade e uma meta válida para o lote.");
    }
    const status = await relatorioDAO.salvarLote(req.usuarioId, loteId ? new ObjectId(loteId) : null, {
        finalidade, nome: nomeValidado, chave: nomeValidado.normalize("NFC").toLowerCase(),
        dieta: dietaValidada, meta
    });
    if (status === "inexistente") return responderErro(res, 404, "Lote não encontrado para esta finalidade.");
    if (status === "duplicado") return responderErro(res, 409, "Já existe um lote com esse nome para esta finalidade.");
    return res.json({ success: true });
}

async function salvarRegistro(req, res) {
    const { tipo, alvoId, data, valor, planejado = null, fornecido = null, observacao = "" } = req.body ?? {};
    const observacaoValidada = texto(observacao, 300);
    if (!["leite", "reprodutor", "trato_animal", "trato_lote"].includes(tipo) ||
        !ObjectId.isValid(alvoId) || !dataCivil(data) || observacaoValidada === null) {
        return responderErro(res, 400, "Confira o tipo, o animal ou lote e a data do lançamento.");
    }

    const trato = tipo === "trato_animal" || tipo === "trato_lote";
    if (trato) {
        const metasValidas = [planejado, fornecido].every(item => item === null || numero(item, 1_000_000, true) !== null);
        if (!metasValidas || (planejado === null && fornecido === null)) {
            return responderErro(res, 400, "Informe a quantidade planejada ou fornecida em kg.");
        }
    } else if (numero(valor, tipo === "leite" ? 10_000 : 1000, true) === null ||
        (tipo === "reprodutor" && !Number.isInteger(valor))) {
        return responderErro(res, 400, "Informe um total diário válido.");
    }

    if (tipo === "trato_lote") {
        const lote = await relatorioDAO.buscarLote(new ObjectId(alvoId), req.usuarioId);
        if (!lote) return responderErro(res, 404, "Lote não encontrado.");
    } else {
        const animal = await boiDAO.buscarPorId(alvoId, req.usuarioId);
        if (!animal) return responderErro(res, 404, "Animal não encontrado.");
        const finalidade = finalidadeAnimal(animal);
        if (!FINALIDADES.includes(finalidade) || (!trato && finalidade !== tipo)) {
            return responderErro(res, 400, "O lançamento não corresponde à finalidade do animal.");
        }
    }

    await relatorioDAO.salvarRegistro(req.usuarioId, {
        tipo, alvo_id: alvoId.toLowerCase(), data, observacao: observacaoValidada,
        ...(trato ? { planejado, fornecido } : { valor })
    });
    return res.json({ success: true });
}

module.exports = { opcoes, listar, salvarPerfil, salvarLote, salvarRegistro };
