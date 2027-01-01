const { test } = require("node:test");
const assert = require("node:assert/strict");
const { ObjectId } = require("mongodb");
const { excluir, impacto, excluirLote, impactoLote } = require("../services/exclusaoArquivadoService");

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

test("lote exige grupos válidos, prévia e confirmação literal da quantidade", async () => {
    const conta = String(new ObjectId());
    const item = { id: String(new ObjectId()), revisaoArquivo: 0 };
    const previaId = String(new ObjectId());
    for (const animais of [[], [item, item], Array(51).fill(item), [{ ...item, revisaoArquivo: -1 }]]) {
        await assert.rejects(impactoLote(conta, { animais, final: true }), { status: 400 });
    }
    await assert.rejects(impactoLote(conta, { animais: [item] }), { status: 400 });
    const dados = { previaId, total: 1, inicio: 0, ids: [item.id], confirmacao: "EXCLUIR 1 ANIMAL" };
    for (const alteracao of [
        { previaId: null }, { inicio: 1 }, { inicio: -1 }, { ids: [] }, { ids: [{}] },
        { confirmacao: "EXCLUIR 1 ANIMAIS" }, { confirmacao: true }, { total: "1" }
    ]) {
        await assert.rejects(excluirLote(conta, { ...dados, ...alteracao }), { status: 400 });
    }
});
