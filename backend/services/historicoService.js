const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const { executarTransacao } = require("../config/database");

async function listar(id, usuarioId) {
    const boi = await boiDAO.buscarPorId(id, usuarioId);
    if (!boi) return null;
    return historicoDAO.buscarPorBoiId(boi._id.toString(), usuarioId);
}

function cadastrar(id, usuarioId, { peso, producao, alimentacao, dataRegistro, dataCivil }) {
    return executarTransacao(async session => {
        const boi = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!boi) return null;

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

        const pesoDaFicha = !ultima || dataRegistro >= new Date(ultima.data_alteracao)
            ? { peso } : undefined;
        await boiDAO.registrarVinculos([boi._id], usuarioId, session, pesoDaFicha);
        return registro;
    });
}

module.exports = { listar, cadastrar };
