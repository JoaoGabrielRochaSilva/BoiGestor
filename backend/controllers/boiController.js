const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");

const { validarGenealogia, dataAteHoje } = require("../services/validacaoGenealogia");
const lactacaoService = require("../services/lactacaoService");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const rebanhoService = require("../services/rebanhoService");
const { tipoDeCadastro, finalidadeAnimal } = require("../utils/tipoAnimal");
const { dataCivilNoFuso } = require("../utils/pesagens");

// Valida os dados comuns ao cadastro e à edição, sem confiar na conta enviada pelo formulário.
function validarAnimal(corpo, { exigirPeso = true } = {}) {
    const { nome, ID, raca, tipo, peso, alimentacao, producao, vacina, acompanhar_reproducao } = corpo || {};
    const obrigatorios = { nome, ID: typeof ID === "number" ? String(ID) : ID, raca, tipo };
    const campoVazio = Object.entries(obrigatorios).find(([, valor]) => typeof valor !== "string" || !valor.trim());
    if (campoVazio) {
        return { erro: "Preencha todos os campos obrigatórios.", campo: campoVazio[0] };
    }

    const informarPeso = exigirPeso || peso !== undefined;
    const pesoNumerico = ["number", "string"].includes(typeof peso) ? Number(peso) : NaN;
    if (informarPeso && (!Number.isFinite(pesoNumerico) || pesoNumerico <= 0)) {
        return { erro: "O peso deve ser um número maior que zero.", campo: "peso" };
    }

    if ([alimentacao, producao, vacina].some(valor => valor != null && typeof valor !== "string")) {
        return { erro: "Informe valores de texto para alimentação, produção e vacina." };
    }

    if (acompanhar_reproducao !== undefined &&
        (typeof acompanhar_reproducao !== "boolean" ||
        (acompanhar_reproducao && finalidadeAnimal({ tipo }) !== "leite"))) {
        return { erro: "Habilite o acompanhamento reprodutivo na ficha de uma leiteira." };
    }

    const genealogia = {};
    const falha = validarGenealogia(corpo, genealogia);
    if (falha) return falha;
    const { procedencia, desmama } = corpo;
    if (procedencia !== undefined && ![null, "nascido", "adquirido"].includes(procedencia)) {
        return { erro: "Selecione uma procedência válida.", campo: "procedencia" };
    }
    if (desmama != null) {
        if (!dataAteHoje(desmama.data, corpo.fuso)) {
            return { erro: "Informe uma data de desmama válida até hoje.", campo: "dataDesmama" };
        }
        if (!Number.isFinite(desmama.peso) || desmama.peso <= 0) {
            return { erro: "Informe o peso na desmama em kg, maior que zero.", campo: "pesoDesmama" };
        }
    }

    return {
        campos: {
            ...genealogia,
            ...(procedencia !== undefined ? { procedencia } : {}),
            ...(desmama !== undefined ? { desmama: desmama && { data: desmama.data, peso: desmama.peso } } : {}),
            nome: nome.trim(),
            ID: String(ID).trim(),
            raca: raca.trim(),
            tipo: tipo.trim(),
            ...(acompanhar_reproducao !== undefined ? { acompanhar_reproducao } : {}),
            ...(informarPeso ? { peso: pesoNumerico } : {}),
            ...(alimentacao != null ? { alimentacao } : {}),
            ...(producao != null ? { producao } : {}),
            ...(vacina !== undefined ? { vacina } : {})
        }
    };
}

async function cadastrar(req, res) {
    try {
        const { erro, campo, campos } = validarAnimal(req.body);
        if (erro) return responderErro(res, 400, erro, campo);

        campos.tipo = tipoDeCadastro(campos.tipo);
        if (!campos.tipo) return responderErro(res, 400, "Selecione Engorda, Leiteira, Reprodutor ou Matriz.", "tipo");

        const { fuso = "UTC" } = req.body;
        let dataRegistro;
        try {
            if (typeof fuso === "string" && fuso.length <= 80) dataRegistro = dataCivilNoFuso(new Date(), fuso);
        } catch (erro) {
            if (!(erro instanceof RangeError)) throw erro;
        }
        if (!dataRegistro) return responderErro(res, 400, "Informe um fuso horário válido.");

        const inicial = lactacaoService.validarInicial(req.body.lactacao, campos, fuso);
        const resultado = await rebanhoService.cadastrar(campos, dataRegistro, req.usuarioId, req.body.partoId, inicial);
        if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem, resultado.campo);

        return res.status(201).json({
            success: true,
            message: "Animal cadastrado com sucesso!",
            boi: formatarDocumento(resultado.boi)
        });
    } catch (erro) {
        if (erro instanceof ErroAplicacao) return responderErro(res, erro.status, erro.message, erro.campo);
        registrarFalha("Erro ao cadastrar animal:", erro);
        return responderErro(res, 500, "Não foi possível cadastrar o animal.");
    }
}

async function listar(req, res) {
    try {
        const bois = await rebanhoService.listar(req.usuarioId);
        return res.status(200).json(bois.map(formatarDocumento));
    } catch (erro) {
        registrarFalha("Erro ao listar animais:", erro);
        return responderErro(res, 500, "Não foi possível listar os animais.");
    }
}

// Uma correção de peso mantém a data e a identificação da última pesagem.
async function atualizar(req, res) {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");

        const { erro, campo, campos } = validarAnimal(req.body, { exigirPeso: false });
        if (erro) return responderErro(res, 400, erro, campo);

        const { pesagemId, pesoAnterior, revisaoPesagem, revisaoGenetica = 0 } = req.body;
        if (pesagemId !== undefined && ((pesagemId !== null &&
            (typeof pesagemId !== "string" || !ObjectId.isValid(pesagemId))) ||
            typeof pesoAnterior !== "number" || !Number.isFinite(pesoAnterior) || campos.peso === undefined)) {
            return responderErro(res, 400, "Confira a pesagem que deseja corrigir.");
        }

        const referencia = { pesagemId, pesoAnterior, revisaoPesagem, revisaoGenetica };
        const resultado = await rebanhoService.atualizar(id, campos, referencia, req.usuarioId);
        if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem, resultado.campo);
        return res.status(200).json({
            success: true,
            message: "Animal atualizado com sucesso!",
            boi: formatarDocumento(resultado.boi)
        });
    } catch (erro) {
        registrarFalha("Erro ao atualizar animal:", erro);
        return responderErro(res, 500, "Não foi possível atualizar o animal.");
    }
}

// Remove o animal e encerra as pendências de vacinação, preservando os registros existentes.
async function remover(req, res) {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");

        const motivo = req.body?.motivoSaida;
        if (motivo !== undefined && !["venda", "morte", "outra"].includes(motivo)) {
            return responderErro(res, 400, "Selecione o motivo da saída.", "motivoSaida");
        }
        const resultado = await rebanhoService.remover(new ObjectId(id), req.usuarioId, motivo, req.body?.revisaoGenetica);
        if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem);
        return res.status(200).json({ success: true, message: "Animal removido com sucesso!" });
    } catch (erro) {
        registrarFalha("Erro ao remover animal:", erro);
        return responderErro(res, 500, "Não foi possível remover o animal.");
    }
}

// Converte o identificador do MongoDB para o formato da interface.
function formatarDocumento(doc) {
    const { _id, ultima_pesagem_id, revisao_vinculos, ...dados } = doc;
    return { ...dados, id: _id.toString() };
}

module.exports = { listar, cadastrar, atualizar, remover };
