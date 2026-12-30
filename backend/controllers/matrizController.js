const { ObjectId } = require("mongodb");
const { responderErro } = require("../middlewares/erros");
const { dataCivilNoFuso } = require("../utils/pesagens");
const { dataCivil, DIA_MS } = require("../services/relatorioService");
const { validarExterno } = require("../services/validacaoGenealogia");
const matrizService = require("../services/matrizService");

function idValido(id) {
    return typeof id === "string" && ObjectId.isValid(id);
}

function hojeNoFuso(fuso = "UTC") {
    if (typeof fuso !== "string" || fuso.length > 80) return null;
    try {
        return dataCivilNoFuso(new Date(), fuso);
    } catch (erro) {
        if (!(erro instanceof RangeError)) throw erro;
        return null;
    }
}

function responder(res, resultado) {
    return resultado.mensagem ? responderErro(res, resultado.status, resultado.mensagem, resultado.campo) : res.json(resultado);
}

async function opcoes(req, res) {
    return res.json(await matrizService.carregarOpcoes(req.usuarioId));
}

async function listar(req, res) {
    const { inicio, fim, lote, fuso } = req.query;
    const hoje = hojeNoFuso(fuso);
    const primeiro = dataCivil(inicio);
    const ultimo = dataCivil(fim);
    if (!hoje || !primeiro || !ultimo || fim > hoje || inicio > fim || ultimo - primeiro >= 366 * DIA_MS) {
        return responderErro(res, 400, "Informe um período válido de até 366 dias, com data final até hoje.");
    }
    if (lote !== undefined && !idValido(lote)) {
        return responderErro(res, 400, "Informe um lote de matrizes válido.");
    }
    return responder(res, await matrizService.listar(req.usuarioId, inicio, fim, lote?.toLowerCase()));
}

async function detalhe(req, res) {
    const { id } = req.params;
    const { ate, fuso } = req.query;
    const hoje = hojeNoFuso(fuso);
    if (!hoje || !idValido(id) || !dataCivil(ate) || ate > hoje) {
        return responderErro(res, 400, "Confira a matriz e a data de consulta da linha do tempo.");
    }
    return responder(res, await matrizService.detalhe(req.usuarioId, id, ate));
}

async function cadastrarLote(req, res) {
    const { nome } = req.body ?? {};
    if (typeof nome !== "string" || !nome.trim() || nome.trim().length > 80) {
        return responderErro(res, 400, "Informe um nome de lote de até 80 caracteres.", "nome");
    }
    const resultado = await matrizService.cadastrarLote(req.usuarioId, nome.trim());
    if (resultado.mensagem) return responder(res, resultado);
    return res.status(201).json({ success: true, message: "Lote de matrizes cadastrado com sucesso." });
}

async function vincularLote(req, res) {
    const { id } = req.params;
    const { loteId } = req.body ?? {};
    if (!idValido(id) || (loteId !== null && !idValido(loteId))) {
        return responderErro(res, 400, "Confira a matriz e o lote selecionado.");
    }
    const resultado = await matrizService.vincularLote(req.usuarioId, id, loteId && new ObjectId(loteId), req.body.revisao);
    if (resultado.mensagem) return responder(res, resultado);
    return res.json({ success: true, message: "Lote reprodutivo atualizado." });
}

function validarEvento(corpo, hoje) {
    const { tipo, data, metodo, resultado, partoPrevisto, crias, reprodutorId, observacao = "" } = corpo;
    if (!hoje) return { erro: "Informe um fuso horário válido." };
    if (!matrizService.tipos.includes(tipo)) return { erro: "Selecione um tipo de evento.", campo: "tipo" };
    if (!dataCivil(data) || data > hoje) return { erro: "Informe uma data de lançamento até hoje.", campo: "data" };
    if (typeof observacao !== "string" || observacao.trim().length > 300) {
        return { erro: "A observação aceita até 300 caracteres.", campo: "observacao" };
    }

    const campos = {
        tipo, data, metodo: null, resultado: null, parto_previsto: null, crias: null,
        reprodutor_id: null, observacao: observacao.trim()
    };
    let doador;
    if (corpo.doadorExterno != null) {
        doador = validarExterno(corpo.doadorExterno);
        if (tipo !== "cobertura" || metodo !== "inseminacao" || reprodutorId != null || !doador || doador.erro) {
            return { erro: doador?.erro || "Confira os dados do doador externo.", campo: "reprodutor" };
        }
    }
    if (tipo === "cobertura") {
        if (!["cobertura", "inseminacao"].includes(metodo)) return { erro: "Selecione cobertura ou inseminação.", campo: "metodo" };
        if (reprodutorId != null && !idValido(reprodutorId)) {
            return { erro: "Selecione um reprodutor ou doador válido.", campo: "reprodutorId" };
        }
        campos.metodo = metodo;
        if (reprodutorId != null) campos.reprodutor_id = new ObjectId(reprodutorId);
    } else if (tipo === "diagnostico") {
        if (!["confirmada", "negativa"].includes(resultado)) return { erro: "Informe o resultado do diagnóstico.", campo: "resultado" };
        if (partoPrevisto != null && (resultado !== "confirmada" || !dataCivil(partoPrevisto) || partoPrevisto < data)) {
            return { erro: "A previsão de parto deve ser igual ou posterior à data do diagnóstico com prenhez confirmada.", campo: "partoPrevisto" };
        }
        campos.resultado = resultado;
        campos.parto_previsto = partoPrevisto ?? null;
    } else {
        if (crias != null && (!Number.isSafeInteger(crias) || crias < 0)) {
            return { erro: "Informe uma quantidade inteira de crias, igual ou maior que zero.", campo: "crias" };
        }
        campos.crias = crias ?? null;
    }
    return { campos, doador };
}

async function salvarEvento(req, res) {
    const { id, eventoId } = req.params;
    if (!idValido(id) || (eventoId !== undefined && !idValido(eventoId))) {
        return responderErro(res, 400, "Confira a identificação da matriz e do lançamento.");
    }
    const corpo = req.body ?? {};
    const destino = eventoId ? corpo.matrizId ?? id : id;
    if (!idValido(destino)) return responderErro(res, 400, "Selecione uma matriz válida.", "matriz");
    if (req.method === "DELETE") {
        return responder(res, await matrizService.salvarEvento(req.usuarioId, id, null, {
            eventoId: new ObjectId(eventoId), revisao: corpo.revisao ?? null
        }));
    }
    const { campos, erro, campo, doador } = validarEvento(corpo, hojeNoFuso(corpo.fuso));
    if (erro) return responderErro(res, 400, erro, campo);

    const resultado = await matrizService.salvarEvento(req.usuarioId, id, campos, {
        eventoId: eventoId && new ObjectId(eventoId), confirmarParentesco: corpo.confirmarParentesco === true,
        doador, destino, revisao: corpo.revisao
    });
    if (resultado.mensagem) return responder(res, resultado);
    return res.status(eventoId ? 200 : 201).json({
        success: true, message: "Lançamento reprodutivo salvo com sucesso.", evento: resultado.evento
    });
}

module.exports = { opcoes, listar, detalhe, cadastrarLote, vincularLote, salvarEvento };
