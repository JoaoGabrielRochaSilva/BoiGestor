const { responderErro } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");

const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");

// Valida os dados comuns ao cadastro e à edição, sem confiar na conta enviada pelo formulário.
function validarAnimal(corpo) {
    const { nome, ID, raca, tipo, peso, alimentacao, producao, vacina } = corpo || {};
    if ([nome, raca, tipo].some(campo => typeof campo !== "string" || !campo.trim()) ||
        !["number", "string"].includes(typeof ID) || !String(ID).trim() ||
        !["number", "string"].includes(typeof peso) || !String(peso).trim()) {
        return { erro: "Preencha todos os campos obrigatórios." };
    }

    const pesoNumerico = Number(peso);
    if (!Number.isFinite(pesoNumerico) || pesoNumerico <= 0) {
        return { erro: "O peso deve ser um número maior que zero." };
    }

    if ([alimentacao, producao, vacina].some(valor => valor !== undefined && valor !== null && typeof valor !== "string")) {
        return { erro: "Informe valores de texto para alimentação, produção e vacina." };
    }

    return {
        campos: {
            nome: nome.trim(),
            ID: String(ID).trim(),
            raca: raca.trim(),
            tipo: tipo.trim(),
            peso: pesoNumerico,
            alimentacao: alimentacao || "Normal",
            producao: producao || "Normal",
            ...(vacina === undefined ? {} : { vacina })
        }
    };
}

async function cadastrar(req, res) {
    try {
        const { erro, campos } = validarAnimal(req.body);
        if (erro) return responderErro(res, 400, erro);

        const existente = await boiDAO.buscarPorIDAnimal(campos.ID, req.usuarioId);
        if (existente) {
            return responderErro(res, 409, `Já existe um animal cadastrado com o ID ${campos.ID}.`);
        }

        const boi = await boiDAO.cadastrar({ ...campos, usuario_id: req.usuarioId });
        return res.status(201).json({
            success: true,
            message: "Animal cadastrado com sucesso!",
            boi: formatarDocumento(boi)
        });
    } catch (erro) {
        console.error("Erro ao cadastrar animal:", erro);
        return responderErro(res, 500, "Não foi possível cadastrar o animal.");
    }
}

async function listar(req, res) {
    try {
        const bois = await boiDAO.listar(req.usuarioId);
        return res.status(200).json(bois.map(formatarDocumento));
    } catch (erro) {
        console.error("Erro ao listar animais:", erro);
        return responderErro(res, 500, "Não foi possível listar os animais.");
    }
}

// Salva o cadastro e seu registro histórico como uma única operação.
async function atualizar(req, res) {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");

        const { erro, campos } = validarAnimal(req.body);
        if (erro) return responderErro(res, 400, erro);

        const resultado = await executarTransacao(async session => {
            const boiAntigo = await boiDAO.buscarPorId(id, req.usuarioId, session);
            if (!boiAntigo) return { status: 404, mensagem: "Animal não encontrado." };

            const existente = await boiDAO.buscarPorIDAnimal(campos.ID, req.usuarioId, session);
            if (existente && !existente._id.equals(boiAntigo._id)) {
                return { status: 409, mensagem: `Já existe um animal cadastrado com o ID ${campos.ID}.` };
            }

            const alteracao = await boiDAO.atualizar(boiAntigo._id, req.usuarioId, campos, session);
            if (!alteracao.matchedCount) return { status: 404, mensagem: "Animal não encontrado." };

            const boi = { ...boiAntigo, ...campos };
            await historicoDAO.registrar({
                boi_id: boiAntigo._id.toString(),
                usuario_id: req.usuarioId,
                data_alteracao: new Date(),
                dados_antigos: boiAntigo,
                dados_novos: boi
            }, session);

            return { boi };
        });

        if (resultado.mensagem) return responderErro(res, resultado.status, resultado.mensagem);
        return res.status(200).json({
            success: true,
            message: "Animal atualizado com sucesso!",
            boi: formatarDocumento(resultado.boi)
        });
    } catch (erro) {
        console.error("Erro ao atualizar animal:", erro);
        return responderErro(res, 500, "Não foi possível atualizar o animal.");
    }
}

// Remove o animal e encerra as pendências de vacinação, preservando os registros existentes.
async function remover(req, res) {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");

        const boiId = new ObjectId(id);
        const removido = await executarTransacao(async session => {
            const resultado = await boiDAO.remover(boiId, req.usuarioId, session);
            if (!resultado.deletedCount) return false;

            await vacinacaoDAO.cancelarPendenciasAnimal(boiId, req.usuarioId, session);
            return true;
        });

        if (!removido) return responderErro(res, 404, "Animal não encontrado.");
        return res.status(200).json({ success: true, message: "Animal removido com sucesso!" });
    } catch (erro) {
        console.error("Erro ao remover animal:", erro);
        return responderErro(res, 500, "Não foi possível remover o animal.");
    }
}

// Converte o identificador do MongoDB para o formato da interface.
function formatarDocumento(doc) {
    const { _id, ...resto } = doc;
    return { ...resto, id: _id.toString() };
}

module.exports = { listar, cadastrar, atualizar, remover };
