const assert = require("node:assert/strict");
const { test } = require("node:test");
const { ObjectId } = require("mongodb");
const { prepararArquivo } = require("../services/arquivadosService");

test("separa o manejo da genealogia e preserva referências e revisões sem copiar campos arbitrários", () => {
    const dadosRestauracao = {
        relatorio: { lote_id: new ObjectId() }, lote_matrizes_id: new ObjectId(),
        revisaoGenetica: 2, revisaoPerfil: 0, revisaoLoteMatrizes: 3, revisao_vinculos: 5,
        alimentacao: "Pasto", vacina: null, producao: "12", ultima_pesagem_id: new ObjectId()
    };
    const animal = Object.freeze({
        _id: new ObjectId(), nome: "Lua", ID: "001", tipo: "Matriz", paiId: new ObjectId().toString(),
        usuario_id: "legado", origem: "externo", extra: true, ...dadosRestauracao
    });
    const arquivo = prepararArquivo(animal, "venda");
    assert.equal(arquivo._id, animal._id);
    assert.equal(arquivo.paiId, animal.paiId);
    assert.equal(arquivo.ID, "001");
    assert.equal(arquivo.sexo, "Fêmea");
    assert.equal(arquivo.motivoSaida, "venda");
    assert.equal(arquivo.origem, "arquivado");
    assert.deepEqual(arquivo.dadosRestauracao, dadosRestauracao);
    for (const campo of ["usuario_id", "extra", ...Object.keys(dadosRestauracao)]) {
        assert.equal(Object.hasOwn(arquivo, campo), false);
    }
});

test("aceita brinco numérico legado e saída sem motivo nem campos opcionais", () => {
    const arquivo = prepararArquivo({ _id: new ObjectId(), ID: 10, tipo: "Touro reprodutor" });
    assert.equal(arquivo.ID, 10);
    assert.equal(arquivo.sexo, "Macho");
    assert.equal(arquivo.motivoSaida, null);
    assert.deepEqual(arquivo.dadosRestauracao, {});
});

test("restaurar e arquivar novamente invalida as revisões anteriores sem importar metadados", () => {
    const { recuperarFicha } = require("../services/arquivadosService");
    const original = { _id: new ObjectId(), nome: "Sol", revisaoGenetica: 4, revisaoPerfil: 2, revisaoLoteMatrizes: 3 };
    const arquivo = prepararArquivo(original, "venda");
    arquivo.dadosRestauracao.usuario_id = "outra conta";
    const ficha = recuperarFicha(arquivo);
    assert.equal(ficha._id, original._id);
    assert.equal(ficha.revisaoGenetica, 5);
    assert.equal(ficha.revisaoPerfil, 3);
    assert.equal(ficha.revisaoLoteMatrizes, 4);
    assert.equal(ficha.usuario_id, undefined);
    assert.equal(ficha.origem, undefined);
    assert.equal(ficha.motivoSaida, undefined);
    assert.ok(prepararArquivo(ficha, "outra").revisaoArquivo > arquivo.revisaoArquivo);
});

test("restaurar preserva o zero legado e prioriza os campos atuais sem criar informações ausentes", () => {
    const { recuperarFicha } = require("../services/arquivadosService");
    const { temManejo } = require("../utils/pesagens");
    const antiga = recuperarFicha({ alimentacao: 0 });
    assert.equal(antiga.alimentacao, 0);
    assert.equal(Object.hasOwn(antiga, "producao"), false);
    assert.equal(temManejo(antiga), true);
    const atual = recuperarFicha({ producao: "12", dadosRestauracao: { producao: 0 } });
    assert.equal(atual.producao, 0);
    assert.equal(temManejo(atual), true);
    assert.equal(temManejo({ producao: "", alimentacao: null }), false);
    assert.equal(temManejo({}), false);
});
