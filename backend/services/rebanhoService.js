const { executarTransacao } = require("../config/database");
const geneticaService = require("./geneticaService");
const geneticaDAO = require("../models/geneticaDAO");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const usuarioDAO = require("../models/usuarioDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");
const { tipoDeCadastro, finalidadeAnimal } = require("../utils/tipoAnimal");
const { pesoDaPesagem } = require("../utils/pesagens");
const { estimar } = require("./cruzamentoService");
const { naoInformada } = require("../utils/racas");

// A estimativa serve apenas para consulta. Não substitui a raça declarada na ficha.
async function listar(usuarioId) {
    const animais = await boiDAO.listar(usuarioId);
    const semRaca = animais.filter(animal => animal.raca === naoInformada && !animal.composicao &&
        (animal.paiId || animal.maeId));
    if (!semRaca.length) return animais;

    const indice = new Map(animais.map(animal => [String(animal._id), animal]));
    const faltaFamiliar = id => id && !indice.has(id);
    if (semRaca.some(animal => faltaFamiliar(animal.paiId) || faltaFamiliar(animal.maeId))) {
        for (const familiar of await geneticaDAO.listar(usuarioId)) indice.set(String(familiar._id), familiar);
    }
    const cache = new Map();
    for (const animal of semRaca) {
        const racas = estimar(String(animal._id), indice, cache);
        if (racas.length) animal.racaEstimada = racas.map(item => item.raca).join(" × ");
    }
    return animais;
}

function identificacaoDuplicada(id) {
    return { status: 409, mensagem: `Já existe um animal cadastrado com o ID ${id}.`, campo: "ID" };
}

const contaIndisponivel = { status: 401, mensagem: "Entre novamente na sua conta para continuar." };
const animalIndisponivel = { status: 404, mensagem: "Animal não encontrado." };

function cadastrar(campos, data, usuarioId) {
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) return contaIndisponivel;
        const existente = await boiDAO.buscarPorIDAnimal(campos.ID, usuarioId, session);
        if (existente) return identificacaoDuplicada(campos.ID);

        const familia = await geneticaService.preparar(campos, null, usuarioId, session);
        if (familia.mensagem) return familia;
        const erroRaca = geneticaService.sincronizarRaca(familia.dados);
        if (erroRaca) return erroRaca;
        for (const externo of familia.externos) await geneticaDAO.cadastrar(externo, usuarioId, session);
        const boi = await boiDAO.cadastrar({ ...familia.dados, usuario_id: usuarioId }, session);
        await historicoDAO.registrar({
            boi_id: boi._id.toString(),
            usuario_id: usuarioId,
            peso: boi.peso,
            data_alteracao: new Date(data),
            data_registro: data,
            tipo_registro: "cadastro"
        }, session);

        return { boi };
    });
}

async function ajustarPeso(animal, peso, { pesagemId, pesoAnterior }, usuarioId, session) {
    const boiId = animal._id.toString();
    const ultima = await historicoDAO.buscarUltimaPesagem(boiId, usuarioId, session);
    const pesoAtual = ultima ? pesoDaPesagem(ultima) : Number(animal.peso);
    if (pesagemId !== undefined &&
        (pesagemId !== (ultima?._id.toString() ?? null) || (pesoAnterior !== pesoAtual && peso !== pesoAtual))) {
        return { status: 409, mensagem: "A última pesagem mudou. Reabra a edição para atualizá-la." };
    }

    if (ultima && pesoAtual !== peso) {
        await historicoDAO.corrigirPesagem(ultima, boiId, usuarioId, peso, session);
    }
    return null;
}

function atualizar(id, campos, referenciaPeso, usuarioId) {
    return executarTransacao(async session => {
        const original = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!original) return animalIndisponivel;

        const dados = { ...campos };
        const erroRaca = geneticaService.sincronizarRaca(dados, original);
        if (erroRaca) return erroRaca;
        // A edição genética não envia nem regrava os campos de manejo da ficha.
        if (campos.tipo !== undefined) {
            const tipo = campos.tipo === original.tipo ? original.tipo : tipoDeCadastro(campos.tipo);
            if (!tipo) return { status: 400, mensagem: "Selecione Engorda, Leiteira, Reprodutor ou Matriz.", campo: "tipo" };
            dados.tipo = tipo;
            if (finalidadeAnimal(original) !== finalidadeAnimal(dados)) dados.relatorio = null;
            if (original.acompanhar_reproducao === true && finalidadeAnimal(dados) !== "leite") {
                dados.acompanhar_reproducao = false;
            }
        }

        const mudouGenealogia = ["sexo", "nascimento", "paiId", "maeId", "tipo", "precisaoNascimento",
            "filiacaoPai", "filiacaoMae", "desmama"].some(campo =>
            campo in dados && (dados[campo] ?? null) !== (original[campo] ?? null));
        const mudouId = dados.ID !== undefined && String(original.ID) !== dados.ID;
        if (mudouId || mudouGenealogia) {
            const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
            if (!conta.matchedCount) return contaIndisponivel;
        }
        if (mudouId) {
            const existente = await boiDAO.buscarPorIDAnimal(dados.ID, usuarioId, session);
            if (existente) return identificacaoDuplicada(dados.ID);
        }

        let externos = [];
        if (mudouGenealogia) {
            const familia = await geneticaService.preparar(dados, original, usuarioId, session);
            if (familia.mensagem) return familia;
            Object.assign(dados, familia.dados);
            externos = familia.externos;
        }

        if (dados.peso !== undefined) {
            const erro = await ajustarPeso(original, dados.peso, referenciaPeso, usuarioId, session);
            if (erro) return erro;
        }

        for (const externo of externos) await geneticaDAO.cadastrar(externo, usuarioId, session);
        const alteracao = await boiDAO.atualizar(original._id, usuarioId, dados, session);
        if (!alteracao.matchedCount) return animalIndisponivel;
        const boi = { ...original, ...dados };
        const alterouFicha = Object.entries(dados).some(([campo, valor]) => campo !== "peso" && original[campo] !== valor);
        if (alterouFicha) {
            await historicoDAO.registrar({
                boi_id: original._id.toString(),
                usuario_id: usuarioId,
                data_alteracao: new Date(),
                tipo_registro: "edicao",
                dados_antigos: original,
                dados_novos: boi
            }, session);
        }

        return { boi };
    });
}

function remover(id, usuarioId, motivo) {
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) return false;
        const animal = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!animal) return false;
        await geneticaService.preservar(animal, usuarioId, session, motivo);
        const resultado = await boiDAO.remover(id, usuarioId, session);
        if (!resultado.deletedCount) return false;

        await vacinacaoDAO.cancelarPendenciasAnimal(id, usuarioId, session);
        return true;
    });
}

module.exports = { listar, cadastrar, atualizar, remover };
