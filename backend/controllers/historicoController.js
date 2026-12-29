const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");
const historicoService = require("../services/historicoService");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { pesoDaPesagem } = require("../utils/pesagens");

async function listarPorBoi(req, res) {
    try {
        const { boi_id } = req.params;

        if (!ObjectId.isValid(boi_id)) {
            return responderErro(res, 400, "Informe um ID de animal válido.");
        }

        const historico = await historicoService.listar(boi_id, req.usuarioId);
        if (!historico) return responderErro(res, 404, "Animal não encontrado.");

        // Mantém o retorno como array, conforme o funcionamento original.
        return res.status(200).json(
            historico.map(formatarDocumento)
        );

    } catch (erro) {
        registrarFalha("Erro ao listar histórico do animal:", erro);

        return responderErro(res, 500, "Não foi possível consultar o histórico do animal.");
    }
}

async function cadastrar(req, res) {
    try {
        const {
            boi_id,
            peso,
            producao,
            alimentacao,
            data_alteracao
        } = req.body || {};

        if (
            typeof boi_id !== "string" ||
            !ObjectId.isValid(boi_id.trim()) ||
            !["number", "string"].includes(typeof peso) ||
            [producao, alimentacao].some(valor => valor !== undefined && typeof valor !== "string")
        ) {
            return responderErro(res, 400, "Preencha todos os campos obrigatórios do histórico.");
        }

        const pesoNumerico = Number(peso);

        if (!Number.isFinite(pesoNumerico) || pesoNumerico <= 0) {
            return responderErro(res, 400, "O peso deve ser um número maior que zero.", "peso");
        }

        let dataRegistro = new Date();
        const dataCivil = typeof data_alteracao === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data_alteracao)
            ? data_alteracao
            : null;

        if (data_alteracao !== undefined && data_alteracao !== null) {
            if (!["string", "number"].includes(typeof data_alteracao)) {
                return responderErro(res, 400, "Informe uma data válida para o histórico.", "data_alteracao");
            }
            dataRegistro = new Date(data_alteracao);

            if (Number.isNaN(dataRegistro.getTime()) || (dataCivil && dataRegistro.toISOString().slice(0, 10) !== dataCivil)) {
                return responderErro(res, 400, "Informe uma data válida para o histórico.", "data_alteracao");
            }
        }

        const historicoSalvo = await historicoService.cadastrar(boi_id.trim(), req.usuarioId, {
            peso: pesoNumerico, producao, alimentacao, dataRegistro, dataCivil, fuso: req.body.fuso
        });
        if (!historicoSalvo) return responderErro(res, 404, "Animal não encontrado.");

        return res.status(201).json({
            success: true,
            message: "Registro do histórico cadastrado com sucesso!",
            historico: formatarDocumento(historicoSalvo)
        });

    } catch (erro) {
        if (erro instanceof ErroAplicacao) return responderErro(res, erro.status, erro.message, erro.campo);
        registrarFalha("Erro ao cadastrar histórico:", erro);

        return responderErro(res, 500, "Não foi possível cadastrar o registro no histórico.");
    }
}

function formatarDocumento(doc) {
    if (!doc) return doc;

    const { _id, ...resto } = doc;

    return {
        ...resto,
        id: _id.toString(),
        peso_pesagem: pesoDaPesagem(doc)
    };
}

async function alterarPesagem(req, res) {
    const { boi_id, id } = req.params;
    return res.json(await historicoService.alterarPesagem(req.usuarioId, boi_id, id, req.body, req.method === "DELETE"));
}

module.exports = {
    alterarPesagem, listarPorBoi,
    cadastrar
};
