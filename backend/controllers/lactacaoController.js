const lactacaoService = require("../services/lactacaoService");

async function salvar(req, res) {
    return res.json(await lactacaoService.salvar(req.usuarioId, req.params.id, req.body));
}

module.exports = { salvar };
