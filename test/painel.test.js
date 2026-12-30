const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

test("o painel separa as contagens por raça e tipo e recria os gráficos ao atualizar", () => {
    const graficos = new Map();
    const destruidos = [];
    let reduzirMovimento = false;
    const painel = {
        window: { matchMedia: () => ({ matches: reduzirMovimento }) },
        document: { getElementById: id => id },
        Chart: class {
            constructor(id, configuracao) {
                graficos.set(id, configuracao);
                this.destroy = () => destruidos.push(id);
            }
        },
        vacinacaoDados: { status: { Pendente: {}, Atrasada: {} } },
        contVacinacao: status => status === "Pendente" ? 3 : 1,
        contarPorCampo: campo => campo === "raca" ? { nelore: 2, gir: 1 } : { matriz: 3 }
    };
    runInNewContext(readFileSync(join(__dirname, "../scripts/painelInterface.js"), "utf8"), painel);
    painel.corDoTema = nome => nome;
    painel.montarGraficoMetasPainel = () => {};
    painel.montarGraficos();

    const raca = graficos.get("graficoRaca");
    const tipo = graficos.get("graficoTipo");
    const vacina = graficos.get("graficoVacina");
    assert.deepEqual([...raca.data.labels], ["nelore", "gir"]);
    assert.deepEqual([...raca.data.datasets[0].data], [2, 1]);
    assert.deepEqual([...tipo.data.labels], ["matriz"]);
    assert.deepEqual([...tipo.data.datasets[0].data], [3]);
    assert.equal(raca.options.animation.delay({ dataIndex: 2 }), 240);

    const rotulo = grafico => grafico.options.plugins.tooltip.callbacks.label;
    assert.equal(rotulo(raca)({ dataset: raca.data.datasets[0], raw: 2 }), "Quantidade: 2 (66.7%)");
    assert.equal(rotulo(vacina)({ dataset: vacina.data.datasets[0], raw: 3, label: "Pendente" }), "Pendente: 3 (75.0%)");

    reduzirMovimento = true;
    painel.montarGraficos();
    for (const grafico of graficos.values()) assert.equal(grafico.options.animation, false);
    assert.deepEqual(destruidos.sort(), ["graficoRaca", "graficoTipo", "graficoVacina"]);
});
