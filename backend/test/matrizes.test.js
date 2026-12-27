const { test } = require("node:test");
const assert = require("node:assert/strict");
const { situacaoDaMatriz, montarRelatorio } = require("../services/matrizService");

const cobertura = { matriz_id: "1", tipo: "cobertura", data: "2026-01-01" };
const diagnostico = { matriz_id: "1", tipo: "diagnostico", resultado: "confirmada", data: "2026-02-02" };

test("estima o parto pela última cobertura do ciclo e atualiza a agenda sem gravar a estimativa", () => {
    const eventos = [{ ...cobertura, data: "2025-11-02" }, cobertura, diagnostico];
    const relatorio = montarRelatorio([{ id: "1", nome: "Lua" }], eventos, "2026-09-01", "2026-09-30");
    assert.equal(relatorio.linhas[0].partoPrevisto, "2026-10-11");
    assert.equal(relatorio.partosPrevistos[0].previsaoEstimada, true);
    assert.equal(diagnostico.parto_previsto, undefined);
    const corrigida = { ...cobertura, metodo: "inseminacao", data: "2026-01-02" };
    assert.equal(situacaoDaMatriz([corrigida, diagnostico]).partoPrevisto, "2026-10-12");
});

test("respeita a previsão manual e não reutiliza coberturas de ciclos anteriores", () => {
    const manual = { ...diagnostico, parto_previsto: "2026-10-07" };
    const atual = situacaoDaMatriz([cobertura, manual, { ...diagnostico, data: "2026-03-01" }]);
    assert.equal(atual.partoPrevisto, manual.parto_previsto);
    assert.ok(!atual.previsaoEstimada);
    const negativa = { ...diagnostico, resultado: "negativa" };
    const parto = { tipo: "parto", data: "2026-10-08" };
    for (const eventos of [[cobertura], [diagnostico], [cobertura, negativa, diagnostico],
        [cobertura, manual, parto], [cobertura, { ...diagnostico, data: "2026-11-01" }]]) {
        assert.equal(situacaoDaMatriz(eventos).partoPrevisto, null);
    }
});
