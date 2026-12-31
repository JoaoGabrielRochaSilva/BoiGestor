const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

function montarRelatorio() {
    const elementos = new Map();
    function elemento(id) {
        if (!elementos.has(id)) {
            elementos.set(id, Object.assign(new EventTarget(), {
                elements: new Proxy({}, { get: (_, campo) => elemento(id + "." + campo) }),
                querySelector: seletor => elemento(id + seletor),
                nextElementSibling: { firstElementChild: { style: {} } },
                replaceChildren() {}, reset() {}, showModal() {}
            }));
        }
        return elementos.get(id);
    }
    const form = elemento("filtrosRelatorio");
    const { finalidade, lote, inicio, fim } = form.elements;
    finalidade.value = "engorda";
    lote.value = "A";
    const opcoes = {
        animais: [{ id: "1", finalidade: "engorda", loteId: "A" }],
        lotes: ["A", "B"].map(id => ({ id, nome: id, finalidade: "engorda" }))
    };
    const dados = {
        finalidades: { engorda: {} }, medida: String, requisitar: async () => opcoes,
        listar: async filtros => ({
            linhas: filtros.lote === "A" ? [{ nome: "Animal A" }] : [], serie: [], tratoLote: {}
        })
    };
    const contexto = {
        document: { getElementById: elemento, querySelectorAll: () => [] },
        AbortController, Option: class {}, racaExibida: animal => animal.raca, QualAba: () => "Relatório",
        FormData: class {
            entries() {
                return Object.entries({ finalidade: finalidade.value, lote: lote.value, inicio: inicio.value, fim: fim.value });
            }
        },
        validarFormulario: (_, regras) => !regras.fim(),
        iniciarAcaoBotao: () => () => {}, atualizarTabelaPaginada() {},
        vacinacaoDados: { hoje: () => "2025-01-31" },
        relatorioDados: dados, lactacaoInterface: { iniciar() {} }, matrizesInterface: { iniciar() {} },
        notificarTexto: (_, mensagem) => assert.fail(mensagem)
    };
    const script = readFileSync(join(__dirname, "../scripts/relatorioInterface.js"), "utf8");
    const app = runInNewContext(script + "\nrelatorioInterface", contexto);
    elemento("formLancamentoRelatorio").elements.escopo.value = "lote";
    return { app, elemento, lote, inicio, fim };
}

test("trocar de lote com datas inválidas esconde a consulta anterior e bloqueia o trato", async () => {
    const { app, elemento, inicio, lote } = montarRelatorio();
    await app.abrir();
    const conteudo = elemento("conteudoRelatorio");
    const trato = elemento("abrirTratoRelatorio");
    assert.equal(elemento("totalAnimaisRelatorio").textContent, "1 animal");
    assert.equal(trato.disabled, false);
    inicio.value = "2025-02-01";
    inicio.dispatchEvent(new Event("input"));
    assert.equal(conteudo.hidden, true);
    assert.equal(trato.disabled, true);
    lote.value = "B";
    lote.dispatchEvent(new Event("change"));
    assert.equal(conteudo.hidden, true);
    assert.equal(elemento("conteudoMatrizesRelatorio").hidden, true);
    assert.equal(trato.disabled, true);
    inicio.value = "2025-01-01";
    await app.abrir();
    assert.equal(conteudo.hidden, false);
    assert.equal(elemento("totalAnimaisRelatorio").textContent, "0 animais");
    assert.equal(trato.disabled, false);
    trato.dispatchEvent(new Event("click"));
    assert.equal(elemento("formLancamentoRelatorio").elements.alvo.value, "B");
});

test("editar o fim durante a consulta impede que a resposta reative os lançamentos", async () => {
    const { app, elemento, fim } = montarRelatorio();
    const consulta = app.abrir();
    fim.value = "2025-01-30";
    fim.dispatchEvent(new Event("input"));
    await consulta;
    assert.equal(elemento("conteudoRelatorio").hidden, true);
    assert.equal(elemento("abrirMedicaoRelatorio").disabled, true);
});
