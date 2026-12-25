const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const usuarioDAO = require("../models/usuarioDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");
const { tipoDeCadastro, finalidadeAnimal } = require("../utils/tipoAnimal");
const { pesoDaPesagem } = require("../utils/pesagens");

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

        const boi = await boiDAO.cadastrar({ ...campos, usuario_id: usuarioId }, session);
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

        // Um cadastro legado pode manter o tipo até o usuário escolher outro.
        const tipo = campos.tipo === original.tipo ? original.tipo : tipoDeCadastro(campos.tipo);
        if (!tipo) return { status: 400, mensagem: "Selecione Engorda, Leiteira, Reprodutor ou Matriz.", campo: "tipo" };
        const dados = { ...campos, tipo };
        if (finalidadeAnimal(original) !== finalidadeAnimal(dados)) dados.relatorio = null;
        if (original.acompanhar_reproducao === true && finalidadeAnimal(dados) !== "leite") {
            dados.acompanhar_reproducao = false;
        }

        if (String(original.ID) !== dados.ID) {
            const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
            if (!conta.matchedCount) return contaIndisponivel;
            const existente = await boiDAO.buscarPorIDAnimal(dados.ID, usuarioId, session);
            if (existente) return identificacaoDuplicada(dados.ID);
        }

        if (dados.peso !== undefined) {
            const erro = await ajustarPeso(original, dados.peso, referenciaPeso, usuarioId, session);
            if (erro) return erro;
        }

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

function remover(id, usuarioId) {
    return executarTransacao(async session => {
        const resultado = await boiDAO.remover(id, usuarioId, session);
        if (!resultado.deletedCount) return false;

        await vacinacaoDAO.cancelarPendenciasAnimal(id, usuarioId, session);
        return true;
    });
}

module.exports = { listar: boiDAO.listar, cadastrar, atualizar, remover };
