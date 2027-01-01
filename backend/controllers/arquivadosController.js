const { ObjectId } = require("mongodb");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const exclusao = require("../services/exclusaoArquivadoService");
const restauracao = require("../services/restauracaoService");
const servico = require("../services/arquivadosService");

async function listar(req, res) {
    res.json(await servico.listar(req.usuarioId));
}

async function consultar(req, res) {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) throw new ErroAplicacao(400, "ID do animal inválido.");
    res.json(await servico.consultar(new ObjectId(id), req.usuarioId));
}

async function analisar(req, res) {
    res.json(await restauracao.analisar(req.usuarioId, req.body?.animais));
}

async function restaurar(req, res) {
    const resultado = await restauracao.restaurar(req.usuarioId, { ...req.body, id: req.params.id });
    res.json(resultado);
}

async function restaurarLote(req, res) {
    res.json(await restauracao.restaurarLote(req.usuarioId, req.body?.animais));
}

async function impacto(req, res) {
    res.json(await exclusao.impacto(req.usuarioId, req.params.id));
}

async function excluir(req, res) {
    res.json(await exclusao.excluir(req.usuarioId, req.params.id, req.body));
}

async function impactoLote(req, res) {
    res.json(await exclusao.impactoLote(req.usuarioId, req.body));
}

async function excluirLote(req, res) {
    res.json(await exclusao.excluirLote(req.usuarioId, req.body));
}

module.exports = {
    listar, consultar, analisar, restaurar, restaurarLote, impacto, excluir, impactoLote, excluirLote
};
