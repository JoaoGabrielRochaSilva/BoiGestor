const { ObjectId } = require("mongodb");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { pesoDaPesagem, dataCivilNoFuso } = require("../utils/pesagens");
const { dataAteHoje } = require("./validacaoGenealogia");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const { executarTransacao } = require("../config/database");

async function listar(id, usuarioId) {
    const boi = await boiDAO.buscarPorId(id, usuarioId);
    if (!boi) return null;
    return historicoDAO.buscarPorBoiId(boi._id.toString(), usuarioId);
}

function validarDia(dia, nascimento, fuso, campo) {
    if (!dataAteHoje(dia, fuso)) throw new ErroAplicacao(400, "Informe uma data de pesagem até hoje.", campo);
    if (nascimento && dia < nascimento) {
        throw new ErroAplicacao(400, "A pesagem não pode ser anterior ao nascimento.", campo);
    }
}

function cadastrar(id, usuarioId, { peso, producao, alimentacao, dataRegistro, dataCivil, fuso = "UTC" }) {
    if (!dataCivil) {
        try {
            if (typeof fuso === "string" && fuso.length <= 80) dataCivil = dataCivilNoFuso(dataRegistro, fuso);
        } catch (erro) {
            if (!(erro instanceof RangeError)) throw erro;
        }
    }
    return executarTransacao(async session => {
        const boi = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!boi) return null;

        validarDia(dataCivil, boi.nascimento, fuso, "data_alteracao");
        const boiId = boi._id.toString();
        const ultima = await historicoDAO.buscarUltimaPesagem(boiId, usuarioId, session);
        const registro = await historicoDAO.registrar({
            boi_id: boiId,
            usuario_id: usuarioId,
            peso,
            ...(producao !== undefined ? { producao: producao.trim() } : {}),
            ...(alimentacao !== undefined ? { alimentacao: alimentacao.trim() } : {}),
            data_alteracao: dataRegistro,
            ...(dataCivil ? { data_registro: dataCivil } : {}),
            tipo_registro: "manual"
        }, session);

        // Uma pesagem retroativa entra no histórico sem substituir um peso mais recente.
        const pesoDaFicha = !ultima || dataRegistro >= new Date(ultima.data_alteracao)
            ? { peso } : undefined;
        await boiDAO.registrarVinculos([boi._id], usuarioId, session, pesoDaFicha);
        return registro;
    });
}

function alterarPesagem(usuarioId, boiId, id, corpo, remover) {
    if (![boiId, id].every(valor => ObjectId.isValid(valor))) {
        throw new ErroAplicacao(400, "Identificação de animal ou pesagem inválida.");
    }
    const { peso, data, fuso, revisao } = corpo ?? {};
    if (!remover && (!Number.isFinite(peso) || peso <= 0)) {
        throw new ErroAplicacao(400, "Informe um peso maior que zero.", "peso");
    }
    return executarTransacao(async session => {
        const animal = await boiDAO.buscarPorId(boiId, usuarioId, session);
        if (!animal) throw new ErroAplicacao(404, "Animal não encontrado.");
        const alvo = animal._id.toString();
        const registro = await historicoDAO.buscarPesagem(new ObjectId(id), alvo, usuarioId, session);
        if (!registro || pesoDaPesagem(registro) === null) throw new ErroAplicacao(404, "Pesagem não encontrada.");
        if (revisao !== (registro.revisao ?? 0)) {
            throw new ErroAplicacao(409, "A pesagem mudou. Reabra a linha do tempo.");
        }
        if (remover) {
            await historicoDAO.removerPesagem(registro, alvo, usuarioId, session);
        } else {
            const dia = data === undefined ? registro.data_registro || new Date(registro.data_alteracao).toISOString().slice(0, 10) : data;
            validarDia(dia, animal.nascimento, fuso, "data");
            await historicoDAO.corrigirPesagem(registro, alvo, usuarioId, peso, session, data);
        }
        // Mover ou remover uma pesagem pode mudar qual registro determina o peso da ficha.
        const ultima = await historicoDAO.buscarUltimaPesagem(alvo, usuarioId, session);
        if (!ultima) throw new ErroAplicacao(409, "Mantenha pelo menos uma pesagem. Você pode corrigir o peso atual.");
        await boiDAO.registrarVinculos([animal._id], usuarioId, session, { peso: pesoDaPesagem(ultima) });
        return { success: true };
    });
}

module.exports = { listar, cadastrar, alterarPesagem };
