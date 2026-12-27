const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { validarArvore } = require("../services/geneticaService");
const { validarGenealogia } = require("../services/validacaoGenealogia");

const avo = { _id: new ObjectId(), nascimento: "2018-03-01", tipo: "Reprodutor" };
const mae = { _id: new ObjectId(), paiId: String(avo._id), tipo: "Matriz" };
const cria = { _id: new ObjectId(), maeId: String(mae._id), nascimento: "2024-03-01" };
const registros = [avo, mae, cria];

test("recusa ciclos, mesmo com datas e sexo desconhecidos", () => {
    assert.equal(validarArvore(cria, registros), undefined);
    assert.equal(validarArvore({ ...avo, paiId: String(cria._id) }, registros).campo, "paiId");
    assert.equal(validarArvore({ ...cria, paiId: String(cria._id) }, registros).campo, "paiId");
});

test("valida as datas nos dois sentidos, atravessando uma geração sem data", () => {
    assert.equal(validarArvore({ ...avo, nascimento: cria.nascimento }, registros).campo, "nascimento");
    assert.equal(validarArvore({ ...cria, nascimento: "2017-03-01" }, registros).campo, "maeId");
});

test("preserva o papel dos familiares já usados e considera o tipo dos animais antigos", () => {
    assert.equal(validarArvore({ ...avo, tipo: "Matriz" }, registros).campo, "sexo");
    assert.equal(validarArvore({ ...cria, maeId: String(avo._id) }, registros).campo, "maeId");
    assert.equal(validarArvore({ ...cria, paiId: cria.maeId }, registros).campo, "paiId");
});

test("rejeita dados inválidos e restringe os campos do familiar externo", () => {
    for (const dados of [{ sexo: "outro" }, { nascimento: "2023-02-29" }, { nascimento: "2999-01-01" },
        { paiId: { $ne: null } }, { maeId: [] }, { maeId: { nome: " " } }, { paiId: "inexistente" }]) {
        assert.ok(validarGenealogia(dados, {}).erro);
    }
    const campos = {};
    assert.equal(validarGenealogia({ paiId: { composicao: [{ raca: "Angus", percentual: 50 }], usuario_id: "outro" } }, campos), undefined);
    assert.equal(campos.paiId.raca, "Angus");
    assert.equal(campos.paiId.usuario_id, undefined);
    assert.equal(Object.hasOwn(campos, "maeId"), false);
});
