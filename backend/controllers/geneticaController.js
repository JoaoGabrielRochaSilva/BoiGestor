const { ObjectId } = require("mongodb");
const { racas, naoInformada } = require("../utils/racas");
const { responderErro } = require("../middlewares/erros");
const descendentesService = require("../services/descendentesService");
const cruzamento = require("../services/cruzamentoService");
const rebanhoService = require("../services/rebanhoService");
const geneticaService = require("../services/geneticaService");
const { camposExternos, validarExterno, validarGenealogia } = require("../services/validacaoGenealogia");

const camposGenealogia = ["nascimento", "paiId", "maeId", "composicao", "fuso",
    "precisaoNascimento", "filiacaoPai", "filiacaoMae"];

function listarRacas(req, res) {
    return res.json({ racas, naoInformada });
}

async function listar(req, res) {
    return res.json(await geneticaService.listar(req.usuarioId));
}

// Não aceita nome, brinco, peso, tipo nem campos de relatórios nesta rota.
async function atualizarGenetica(req, res) {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");
    const corpo = req.body;
    const permitidos = ["sexo", "raca", ...camposGenealogia];
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo) ||
        Object.keys(corpo).some(campo => !permitidos.includes(campo))) {
        return responderErro(res, 400, "Envie somente dados de genética.");
    }
    const campos = {};
    const falha = validarGenealogia(corpo, campos);
    if (falha) return responderErro(res, 400, falha.erro, falha.campo);
    if (corpo.raca !== undefined) {
        if (typeof corpo.raca !== "string" || !corpo.raca.trim()) {
            return responderErro(res, 400, "Informe a raça do animal.", "raca");
        }
        campos.raca = corpo.raca.trim();
    }
    if (!Object.keys(campos).length) return responderErro(res, 400, "Informe os dados que deseja alterar.");
    const resultado = await rebanhoService.atualizar(id, campos, {}, req.usuarioId);
    if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem, resultado.campo);
    return res.json({ success: true, message: "Dados genéticos atualizados." });
}

async function atualizarExterno(req, res) {
    const dados = validarExterno(req.body, true);
    if (dados?.erro) return responderErro(res, 400, dados.erro);
    if (!ObjectId.isValid(req.params.id) || !dados) {
        return responderErro(res, 400, "Confira a identificação e informe ao menos um dado do familiar.");
    }
    const permitidos = [...camposExternos, ...camposGenealogia];
    if (Object.keys(req.body).some(campo => !permitidos.includes(campo))) {
        return responderErro(res, 400, "Envie somente os dados editáveis do familiar externo.");
    }
    const falha = validarGenealogia(req.body, dados);
    if (falha) return responderErro(res, 400, falha.erro, falha.campo);
    if (!Object.keys(dados).length) return responderErro(res, 400, "Informe os dados que deseja alterar.");
    const resultado = await geneticaService.atualizarExterno(new ObjectId(req.params.id), req.usuarioId, dados);
    if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem, resultado.campo);
    return res.json({ success: true, message: "Animal externo atualizado." });
}

async function desempenho(req, res) {
    return res.json(await descendentesService.listar(req.usuarioId, req.query));
}

async function composicao(req, res) {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");
    const resultado = await cruzamento.composicao(req.usuarioId, id.toLowerCase());
    if (!resultado) return responderErro(res, 404, "Animal não encontrado nesta conta.");
    return res.json(resultado);
}

async function simular(req, res) {
    const { paiId, maeId } = req.query;
    if (![paiId, maeId].every(id => typeof id === "string" && ObjectId.isValid(id))) {
        return responderErro(res, 400, "Selecione os dois animais para simular.");
    }
    const resultado = await cruzamento.simular(req.usuarioId, paiId.toLowerCase(), maeId.toLowerCase());
    if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem);
    return res.json(resultado);
}

async function calcular(req, res) {
    const pai = cruzamento.validarComposicao(req.body?.pai);
    const mae = cruzamento.validarComposicao(req.body?.mae);
    if (pai.erro || mae.erro) return responderErro(res, 400, pai.erro || mae.erro, pai.erro ? "pai" : "mae");
    const { paiId, maeId } = req.body || {};
    if (paiId != null || maeId != null) {
        if ([paiId, maeId].some(id => id != null && (typeof id !== "string" || !ObjectId.isValid(id))) ||
            (paiId && pai.composicao) || (maeId && mae.composicao) || paiId === maeId) {
            return responderErro(res, 400, "Confira os familiares selecionados.");
        }
        const resultado = await cruzamento.preverCria(req.usuarioId, paiId, maeId, pai.composicao, mae.composicao);
        if (!resultado) return responderErro(res, 404, "Familiar não encontrado nesta conta.");
        return res.json(resultado);
    }
    if (!pai.composicao && !mae.composicao) return responderErro(res, 400, "Informe ao menos uma raça.");
    return res.json(cruzamento.resumo(cruzamento.combinar(pai.composicao || [], mae.composicao || [])));
}

module.exports = { listarRacas, listar, atualizarGenetica, atualizarExterno, desempenho, composicao, simular, calcular };
