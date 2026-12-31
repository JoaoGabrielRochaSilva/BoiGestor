const { ObjectId } = require("mongodb");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const servico = require("../services/arquivadosService");

async function listar(req, res) {
    res.json(await servico.listar(req.usuarioId));
}

async function consultar(req, res) {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) throw new ErroAplicacao(400, "ID do animal inválido.");
    res.json(await servico.consultar(new ObjectId(id), req.usuarioId));
}

module.exports = { listar, consultar };
