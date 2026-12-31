const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { excluir, impacto } = require("../services/exclusaoArquivadoService");

test("exclusão exige alvo, revisão, prévia e confirmação explícita antes de iniciar uma transação", async () => {
    const usuarioId = String(new ObjectId());
    const id = String(new ObjectId());
    const dados = { id, confirmar: true, revisaoArquivo: 1, quantidades: {} };
    for (const alteracao of [
        { id: String(new ObjectId()) }, { confirmar: false }, { confirmar: "true" },
        { revisaoArquivo: -1 }, { revisaoArquivo: "1" }, { quantidades: null }
    ]) {
        assert.throws(() => excluir(usuarioId, id, { ...dados, ...alteracao }), { status: 400 });
    }
    assert.throws(() => excluir(usuarioId, id), { status: 400 });
    await assert.rejects(impacto(usuarioId, "invalido"), { status: 400 });
});
