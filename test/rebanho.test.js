const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

function carregarScripts(contexto) {
    const ler = nome => readFileSync(join(__dirname, "../scripts", nome + ".js"), "utf8");
    runInNewContext(["dados", "interface"].map(ler).join("\n"), contexto);
    return contexto;
}

test("o painel espera uma consulta válida e aceita um rebanho vazio após nova tentativa", async () => {
    const header = { inert: true };
    const aviso = { hidden: false, querySelector: () => mensagem };
    const mensagem = {};
    const botao = {};
    let tentativas = 0;
    const telas = [];
    const app = carregarScripts({
        document: {
            getElementById: id => id === "carregamentoInicial" ? aviso : botao,
            querySelector: () => header
        },
        vacinacaoDados: { carregar: async () => {} },
        requisitarJson: async () => {
            if (++tentativas === 1) throw new Error("Sem conexão");
            return [];
        },
        mostraDiv: () => {},
        clicou: aba => telas.push(aba)
    });
    app.acompanharDataVacinacao = () => {};
    await app.carregarPainelInicial();
    assert.equal(app.bois, null);
    assert.equal(header.inert, true);
    assert.equal(botao.hidden, false);
    assert.deepEqual(telas, []);
    await app.carregarPainelInicial();
    assert.equal(app.bois.length, 0);
    assert.equal(header.inert, false);
    assert.equal(aviso.hidden, true);
    assert.deepEqual(telas, ["Painel"]);
});

test("cada aba restaura somente o filtro aplicado e descarta alterações não confirmadas", () => {
    let aba = "Animais";
    const raca = { value: "Angus" };
    const statusVacina = { value: "Todos" };
    const form = {
        elements: { statusVacina, namedItem: nome => nome === "statusVacina" ? statusVacina : raca },
        reset: () => { raca.value = ""; },
        closest: () => ({ close() {}, showModal() {} })
    };
    const app = carregarScripts({
        document: { getElementById: () => form },
        FormData: class {
            *[Symbol.iterator]() { yield ["racaFiltroAnimais", raca.value]; }
        },
        QualAba: () => aba,
        validarFormulario: () => true,
        vacinacaoDados: { obterResumo: () => ({}) },
        vacinacaoInterface: { aplicarFiltro() {} }
    });
    app.mostrarTabelaRebanho = () => {};
    app.aplicarFiltro();
    aba = "Vacinação";
    app.abrirFiltroAnimais();
    assert.equal(raca.value, "");
    raca.value = "Gir";
    app.aplicarFiltro();
    aba = "Animais";
    app.abrirFiltroAnimais();
    assert.equal(raca.value, "Angus");
    raca.value = "Nelore";
    app.abrirFiltroAnimais();
    assert.equal(raca.value, "Angus");
    app.limparFiltro();
    aba = "Vacinação";
    app.abrirFiltroAnimais();
    assert.equal(raca.value, "Gir");
});
