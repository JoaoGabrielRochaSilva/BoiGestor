const { responderErro, registrarFalha } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const { executarTransacao } = require("../config/database");
const { pesoDaPesagem } = require("../utils/pesagens");

async function listarPorBoi(req, res) {
    try {
        const { boi_id } = req.params;

        if (!ObjectId.isValid(boi_id)) {
            return responderErro(res, 400, "Informe um ID de animal válido.");
        }

        const boi = await boiDAO.buscarPorId(boi_id, req.usuarioId);
        if (!boi) return responderErro(res, 404, "Animal não encontrado.");
        const historico = await historicoDAO.buscarPorBoiId(boi._id.toString(), req.usuarioId);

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

        const historicoSalvo = await executarTransacao(async session => {
            const boi = await boiDAO.buscarPorId(boi_id.trim(), req.usuarioId, session);
            if (!boi) return null;

            const boiId = boi._id.toString();
            const ultima = await historicoDAO.buscarUltimaPesagem(boiId, req.usuarioId, session);
            const registro = await historicoDAO.registrar({
                boi_id: boiId,
                usuario_id: req.usuarioId,
                peso: pesoNumerico,
                ...(producao !== undefined ? { producao: producao.trim() } : {}),
                ...(alimentacao !== undefined ? { alimentacao: alimentacao.trim() } : {}),
                data_alteracao: dataRegistro,
                ...(dataCivil ? { data_registro: dataCivil } : {}),
                tipo_registro: "manual"
            }, session);

            const pesoDaFicha = !ultima || dataRegistro >= new Date(ultima.data_alteracao)
                ? { peso: pesoNumerico } : undefined;
            await boiDAO.registrarVinculos([boi._id], req.usuarioId, session, pesoDaFicha);
            return registro;
        });
        if (!historicoSalvo) return responderErro(res, 404, "Animal não encontrado.");

        return res.status(201).json({
            success: true,
            message: "Registro do histórico cadastrado com sucesso!",
            historico: formatarDocumento(historicoSalvo)
        });

    } catch (erro) {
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

module.exports = {
    listarPorBoi,
    cadastrar
};
