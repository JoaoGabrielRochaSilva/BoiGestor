const { ObjectId } = require("mongodb");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");

async function listarPorBoi(req, res) {
    try {
        const { boi_id } = req.params;

        if (!ObjectId.isValid(boi_id)) {
            return res.status(400).json({
                success: false,
                message: "Informe um ID de animal válido."
            });
        }

        const boi = await boiDAO.buscarPorId(boi_id, req.usuarioId);
        if (!boi) return res.status(404).json({ success: false, message: "Animal não encontrado." });
        const historico = await historicoDAO.buscarPorBoiId(boi._id.toString(), req.usuarioId);

        // Mantém o retorno como array, conforme o funcionamento original.
        return res.status(200).json(
            historico.map(formatarDocumento)
        );

    } catch (erro) {
        console.error("Erro ao listar histórico do animal:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível consultar o histórico do animal."
        });
    }
}

async function cadastrar(req, res) {
    try {
        const {
            boi_id,
            peso,
            producao,
            alimentacao,
            data_alteracao,
            tipo_registro
        } = req.body || {};

        if (
            typeof boi_id !== "string" ||
            !ObjectId.isValid(boi_id.trim()) ||
            peso === undefined ||
            peso === null ||
            String(peso).trim() === "" ||
            typeof producao !== "string" || !producao.trim() ||
            typeof alimentacao !== "string" || !alimentacao.trim()
        ) {
            return res.status(400).json({
                success: false,
                message: "Preencha todos os campos obrigatórios do histórico."
            });
        }

        const pesoNumerico = Number(peso);

        if (!Number.isFinite(pesoNumerico) || pesoNumerico <= 0) {
            return res.status(400).json({
                success: false,
                message: "O peso deve ser um número maior que zero."
            });
        }

        let dataRegistro = new Date();
        const dataCivil = typeof data_alteracao === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data_alteracao)
            ? data_alteracao
            : null;

        if (data_alteracao !== undefined && data_alteracao !== null) {
            dataRegistro = new Date(data_alteracao);

            if (Number.isNaN(dataRegistro.getTime()) || (dataCivil && dataRegistro.toISOString().slice(0, 10) !== dataCivil)) {
                return res.status(400).json({
                    success: false,
                    message: "Informe uma data válida para o histórico."
                });
            }
        }

        const boi = await boiDAO.buscarPorId(boi_id.trim(), req.usuarioId);
        if (!boi) return res.status(404).json({ success: false, message: "Animal não encontrado." });

        const novoHistorico = {
            boi_id: boi._id.toString(),
            usuario_id: req.usuarioId,
            peso: pesoNumerico,
            producao: producao.trim(),
            alimentacao: alimentacao.trim(),
            data_alteracao: dataRegistro,
            ...(dataCivil ? { data_registro: dataCivil } : {}),
            tipo_registro: (typeof tipo_registro === "string" ? tipo_registro.trim() : "") || "manual"
        };

        const historicoSalvo = await historicoDAO.registrar(novoHistorico);

        return res.status(201).json({
            success: true,
            message: "Registro do histórico cadastrado com sucesso!",
            historico: formatarDocumento(historicoSalvo)
        });

    } catch (erro) {
        console.error("Erro ao cadastrar histórico:", erro);

        return res.status(500).json({
            success: false,
            message: "Não foi possível cadastrar o registro no histórico."
        });
    }
}

function formatarDocumento(doc) {
    if (!doc) return doc;

    const { _id, ...resto } = doc;

    return {
        id: _id.toString(),
        ...resto
    };
}

module.exports = {
    listarPorBoi,
    cadastrar
};
