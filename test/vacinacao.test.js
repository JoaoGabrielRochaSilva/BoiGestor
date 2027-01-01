const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const script = readFileSync(join(__dirname, "../scripts/vacinacao/vacinacaoDados.js"), "utf8");
const vacinacao = runInNewContext(script + "\nvacinacaoDados", { requisitarJson: () => dados });
const lote = { animais_ids: ["lua", "sol"], quantidade_doses: 3 };
const aplicada = { boi_id: "lua", numero_dose: 1, data_aplicacao: "2026-01-01" };
const abertas = ["lua", "sol"].map((boi_id, i) => ({
    boi_id, numero_dose: 2 - i, data_prevista: vacinacao.hoje()
}));
const dados = {
    vacinas: [], lotes: [lote],
    animais: lote.animais_ids.map(id => ({ id })),
    aplicacoes: [aplicada, ...abertas]
};

test("a saída zera os indicadores do rebanho sem apagar o histórico de vacinação", async () => {
    await vacinacao.carregar();
    assert.equal(vacinacao.obterResumo().totais["Em dia"], 1);
    assert.equal(vacinacao.obterResumo().totais["Aplicar hoje"], 2);
    dados.animais = [];
    dados.aplicacoes = [aplicada, ...abertas.map(dose => ({ ...dose, cancelada: true }))];
    await vacinacao.carregar();
    const { totais, porAnimal } = vacinacao.obterResumo();
    assert.deepEqual(Object.values(totais), [0, 0, 0, 0]);
    assert.equal(porAnimal.get("lua")["Em dia"], 1);
    assert.equal(vacinacao.resumoLote(lote, dados.aplicacoes).canceladas, 5);
});

test("a agenda distingue doses geradas das que aguardam a anterior", () => {
    const resumo = vacinacao.resumoLote(lote, [aplicada, ...abertas]);
    assert.deepEqual({ ...resumo }, { previstas: 6, aplicadas: 1, abertas: 2, aguardando: 3, canceladas: 0 });
});

test("falha na sincronização invalida as contagens até uma nova leitura válida", async () => {
    let resposta = { vacinas: [], lotes: [lote], animais: [{ id: "lua" }], aplicacoes: [aplicada] };
    const api = runInNewContext(script + "\nvacinacaoDados", {
        requisitarJson: async () => {
            if (!resposta) throw new Error("Sem conexão");
            return resposta;
        }
    });
    await api.carregar();
    assert.equal(api.obterResumo().totais["Em dia"], 1);
    resposta = null;
    await assert.rejects(api.carregar(), /Sem conexão/);
    assert.equal(api.obterResumo(), null);
    resposta = { vacinas: [], lotes: [lote], animais: [], aplicacoes: [aplicada] };
    await api.carregar();
    assert.equal(api.obterResumo().totais["Em dia"], 0);
    assert.equal(api.obterResumo().porAnimal.get("lua")["Em dia"], 1);
});

test("uma consulta atrasada não restaura contagens antigas nem invalida o resumo mais recente", async () => {
    const pendentes = [];
    const api = runInNewContext(script + "\nvacinacaoDados", {
        requisitarJson: () => new Promise((resolve, reject) => pendentes.push({ resolve, reject }))
    });
    const antiga = api.carregar();
    const falha = api.carregar();
    const atual = api.carregar();
    const semAnimais = { animais: [], vacinas: [], lotes: [], aplicacoes: [] };
    pendentes[2].resolve(semAnimais);
    await atual;
    pendentes[0].resolve({ ...semAnimais, animais: [{ id: "lua" }], aplicacoes: [aplicada] });
    await antiga;
    assert.equal(api.obterResumo().totais["Em dia"], 0);
    pendentes[1].reject(new Error("Sem conexão"));
    await assert.rejects(falha, /Sem conexão/);
    assert.equal(api.obterResumo().totais["Em dia"], 0);
});
