const { responderErro } = require("../middlewares/erros");
const { ObjectId } = require("mongodb");

const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");
const { tipoDeCadastro, finalidadeAnimal } = require("../utils/tipoAnimal");
const { pesoDaPesagem, dataCivilNoFuso } = require("../utils/pesagens");

// Valida os dados comuns ao cadastro e à edição, sem confiar na conta enviada pelo formulário.
function validarAnimal(corpo, { exigirPeso = true } = {}) {
    const { nome, ID, raca, tipo, peso, alimentacao, producao, vacina } = corpo || {};
    if ([nome, raca, tipo].some(campo => typeof campo !== "string" || !campo.trim()) ||
        !["number", "string"].includes(typeof ID) || !String(ID).trim()) {
        return { erro: "Preencha todos os campos obrigatórios." };
    }

    const informarPeso = exigirPeso || peso !== undefined;
    const pesoNumerico = Number(peso);
    if (informarPeso && (!["number", "string"].includes(typeof peso) ||
        !Number.isFinite(pesoNumerico) || pesoNumerico <= 0)) {
        return { erro: "O peso deve ser um número maior que zero." };
    }

    if ([alimentacao, producao, vacina].some(valor => valor != null && typeof valor !== "string")) {
        return { erro: "Informe valores de texto para alimentação, produção e vacina." };
    }

    return {
        campos: {
            nome: nome.trim(),
            ID: String(ID).trim(),
            raca: raca.trim(),
            tipo: tipo.trim(),
            ...(informarPeso ? { peso: pesoNumerico } : {}),
            ...(alimentacao != null ? { alimentacao } : {}),
            ...(producao != null ? { producao } : {}),
            ...(vacina !== undefined ? { vacina } : {})
        }
    };
}

async function cadastrar(req, res) {
    try {
        const { erro, campos } = validarAnimal(req.body);
        if (erro) return responderErro(res, 400, erro);

        campos.tipo = tipoDeCadastro(campos.tipo);
        if (!campos.tipo) return responderErro(res, 400, "Selecione Engorda, Leiteira ou Reprodutor.");

        const { fuso = "UTC" } = req.body;
        let dataRegistro;
        try {
            if (typeof fuso === "string" && fuso.length <= 80) dataRegistro = dataCivilNoFuso(new Date(), fuso);
        } catch (erro) {
            if (!(erro instanceof RangeError)) throw erro;
        }
        if (!dataRegistro) return responderErro(res, 400, "Informe um fuso horário válido.");

        const boi = await executarTransacao(async session => {
            const existente = await boiDAO.buscarPorIDAnimal(campos.ID, req.usuarioId, session);
            if (existente) return null;

            const cadastrado = await boiDAO.cadastrar({ ...campos, usuario_id: req.usuarioId }, session);
            await historicoDAO.registrar({
                boi_id: cadastrado._id.toString(),
                usuario_id: req.usuarioId,
                peso: cadastrado.peso,
                data_alteracao: new Date(dataRegistro),
                data_registro: dataRegistro,
                tipo_registro: "cadastro"
            }, session);
            return cadastrado;
        });
        if (!boi) return responderErro(res, 409, `Já existe um animal cadastrado com o ID ${campos.ID}.`);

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

// Uma correção de peso mantém a data e a identificação da última pesagem.
async function atualizar(req, res) {
    try {
        const { id } = req.params;
        if (!ObjectId.isValid(id)) return responderErro(res, 400, "ID do animal inválido.");

        const { erro, campos } = validarAnimal(req.body, { exigirPeso: false });
        if (erro) return responderErro(res, 400, erro);

        const { pesagemId, pesoAnterior } = req.body;
        if (pesagemId !== undefined && ((pesagemId !== null &&
            (typeof pesagemId !== "string" || !ObjectId.isValid(pesagemId))) ||
            typeof pesoAnterior !== "number" || !Number.isFinite(pesoAnterior) || campos.peso === undefined)) {
            return responderErro(res, 400, "Confira a pesagem que deseja corrigir.");
        }

        const resultado = await executarTransacao(async session => {
            const boiAntigo = await boiDAO.buscarPorId(id, req.usuarioId, session);
            if (!boiAntigo) return { status: 404, mensagem: "Animal não encontrado." };

            // Um cadastro legado pode manter seu tipo atual até que o usuário escolha um tipo válido.
            const tipo = campos.tipo === boiAntigo.tipo ? boiAntigo.tipo : tipoDeCadastro(campos.tipo);
            if (!tipo) return { status: 400, mensagem: "Selecione Engorda, Leiteira ou Reprodutor." };
            const dados = { ...campos, tipo };
            if (finalidadeAnimal(boiAntigo) !== finalidadeAnimal(dados)) dados.relatorio = null;

            const existente = await boiDAO.buscarPorIDAnimal(dados.ID, req.usuarioId, session);
            if (existente && !existente._id.equals(boiAntigo._id)) {
                return { status: 409, mensagem: `Já existe um animal cadastrado com o ID ${dados.ID}.` };
            }

            if (dados.peso !== undefined) {
                const boiId = boiAntigo._id.toString();
                const ultima = await historicoDAO.buscarUltimaPesagem(boiId, req.usuarioId, session);
                const pesoAtual = ultima ? pesoDaPesagem(ultima) : Number(boiAntigo.peso);
                if (pesagemId !== undefined &&
                    (pesagemId !== (ultima?._id.toString() ?? null) ||
                    (pesoAnterior !== pesoAtual && dados.peso !== pesoAtual))) {
                    return { status: 409, mensagem: "A última pesagem mudou. Reabra a edição para atualizá-la." };
                }

                if (ultima && pesoAtual !== dados.peso) {
                    await historicoDAO.corrigirPesagem(ultima, boiId, req.usuarioId, dados.peso, session);
                }
            }

            const alteracao = await boiDAO.atualizar(boiAntigo._id, req.usuarioId, dados, session);
            if (!alteracao.matchedCount) return { status: 404, mensagem: "Animal não encontrado." };

            const boi = { ...boiAntigo, ...dados };
            const alterouFicha = Object.entries(dados).some(([campo, valor]) => campo !== "peso" && boiAntigo[campo] !== valor);
            if (alterouFicha) {
                await historicoDAO.registrar({
                    boi_id: boiAntigo._id.toString(),
                    usuario_id: req.usuarioId,
                    data_alteracao: new Date(),
                    tipo_registro: "edicao",
                    dados_antigos: boiAntigo,
                    dados_novos: boi
                }, session);
            }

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
    const { _id, ultima_pesagem_id, ...resto } = doc;
    return { ...resto, id: _id.toString() };
}

module.exports = { listar, cadastrar, atualizar, remover };
