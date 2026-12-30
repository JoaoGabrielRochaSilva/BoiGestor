const servico = require("../services/vacinacaoService");

async function listar(req, res) {
    return res.json(await servico.listar(req.usuarioId));
}

async function cadastrarVacina(req, res) {
    return res.status(201).json(await servico.cadastrarVacina(req.usuarioId, req.body));
}

async function atualizarVacina(req, res) {
    return res.json(await servico.atualizarVacina(req.usuarioId, req.params.id, req.body));
}

async function excluirVacina(req, res) {
    return res.json(await servico.excluirVacina(req.usuarioId, req.params.id, req.body?.revisao));
}

async function cadastrarLote(req, res) {
    return res.status(201).json(await servico.cadastrarLote(req.usuarioId, req.body));
}

async function atualizarLote(req, res) {
    return res.json(await servico.atualizarLote(req.usuarioId, req.params.id, req.body));
}

async function excluirLote(req, res) {
    return res.json(await servico.excluirLote(req.usuarioId, req.params.id, req.body?.revisao));
}

async function atualizarAplicacao(req, res) {
    return res.json(await servico.atualizarAplicacao(req.usuarioId, req.params.id, req.body));
}

module.exports = {
    listar, cadastrarVacina, atualizarVacina, excluirVacina, cadastrarLote, atualizarLote,
    excluirLote, atualizarAplicacao
};
