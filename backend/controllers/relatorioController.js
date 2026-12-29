const servico = require("../services/desempenhoService");

async function opcoes(req, res) {
    return res.json(await servico.opcoes(req.usuarioId));
}

async function metas(req, res) {
    return res.json(await servico.metas(req.usuarioId, req.query));
}

async function listar(req, res) {
    return res.json(await servico.listar(req.usuarioId, req.query));
}

async function salvarPerfil(req, res) {
    return res.json(await servico.salvarPerfil(req.usuarioId, req.params.id, req.body));
}

async function salvarLote(req, res) {
    return res.json(await servico.salvarLote(req.usuarioId, req.body));
}

async function salvarRegistro(req, res) {
    return res.json(await servico.salvarRegistro(req.usuarioId, req.body, req.params.id));
}

async function removerRegistro(req, res) {
    return res.json(await servico.removerRegistro(req.usuarioId, req.params.id, req.body?.revisao));
}

async function removerLote(req, res) {
    return res.json(await servico.removerLote(req.usuarioId, req.params.id, req.body?.revisao));
}

module.exports = { removerRegistro, removerLote, opcoes, metas, listar, salvarPerfil, salvarLote, salvarRegistro };
