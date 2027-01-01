const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

function carregarScripts(contexto) {
    const ler = nome => readFileSync(join(__dirname, "../scripts/rebanho", nome + ".js"), "utf8");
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
        sessaoDaPaginaAtiva: () => true,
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

test("a retomada e o aviso entre abas atualizam a lista sem trocar a revisão da edição", async () => {
    const pendentes = [];
    const janela = new EventTarget();
    const documento = new EventTarget();
    let canal;
    let ativa = true;
    janela.BroadcastChannel = class {
        constructor() { canal = this; }
    };
    const app = carregarScripts({
        window: janela, document: documento, BroadcastChannel: janela.BroadcastChannel,
        QualAba: () => "Painel",
        sessaoDaPaginaAtiva: () => ativa,
        vacinacaoDados: { carregar: async () => {}, obterResumo: () => null },
        requisitarJson: () => new Promise(resolve => pendentes.push(resolve))
    });
    const exibicoes = [];
    app.atualizarExibicaoRebanho = () => exibicoes.push(app.bois.length);
    app.bois = [{ id: "1", revisaoGenetica: 1 }];
    runInNewContext("animalSelecionado = bois[0]", app);
    app.acompanharRebanho();

    documento.hidden = true;
    canal.onmessage({ data: "rebanho" });
    assert.equal(pendentes.length, 0);
    documento.hidden = false;
    documento.dispatchEvent(new Event("visibilitychange"));
    janela.dispatchEvent(new Event("focus"));
    assert.equal(pendentes.length, 1);
    const anterior = app.revalidarRebanho();
    canal.onmessage({ data: "rebanho" });
    const atual = app.revalidarRebanho();
    pendentes[1]([{ id: "1", revisaoGenetica: 2 }, { id: "2" }]);
    assert.equal(await atual, true);
    pendentes[0]([]);
    assert.equal(await anterior, false);
    assert.equal(app.bois[0].revisaoGenetica, 2);
    assert.equal(runInNewContext("animalSelecionado.revisaoGenetica", app), 1);

    janela.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    const retorno = app.revalidarRebanho();
    pendentes[2]([]);
    assert.equal(await retorno, true);
    const tardia = app.revalidarRebanho();
    ativa = false;
    pendentes[3]([{ id: "3" }]);
    assert.equal(await tardia, false);
    canal.onmessage({ data: "rebanho" });
    assert.equal(pendentes.length, 4);
    assert.deepEqual(app.bois, []);
    assert.deepEqual(exibicoes, [2, 0]);
});

test("falha ao revalidar preserva a lista e permite nova leitura sem repetir a gravação", async () => {
    let chamadas = 0;
    const avisos = [];
    const app = carregarScripts({
        document: { querySelector: () => null },
        sessaoDaPaginaAtiva: () => true,
        vacinacaoDados: { carregar: async () => {}, obterResumo: () => null },
        notificarTexto: (_, mensagem) => avisos.push(mensagem),
        requisitarJson: async caminho => {
            assert.equal(caminho, "/bois");
            if (++chamadas === 1) throw new Error("Sem conexão");
            return [];
        }
    });
    app.bois = [{ id: "1" }];
    let exibicoes = 0;
    app.atualizarExibicaoRebanho = () => exibicoes++;
    assert.equal(await app.revalidarRebanho(), false);
    assert.equal(app.bois.length, 1);
    assert.deepEqual(avisos, ["Sem conexão"]);
    assert.equal(await app.revalidarRebanho(), true);
    assert.deepEqual(app.bois, []);
    assert.equal(await app.revalidarRebanho(), true);
    assert.equal(exibicoes, 1);
});

test("a sincronização atualiza o módulo ativo e espera o fechamento da ficha em edição", async () => {
    let aba = "Genética";
    let dialog = null;
    let ativa = true;
    const chamadas = [];
    const documento = Object.assign(new EventTarget(), { querySelector: () => dialog });
    const janela = new EventTarget();
    let canal;
    janela.BroadcastChannel = class {
        constructor() { canal = this; }
        postMessage(dados) { chamadas.push(dados); }
    };
    const app = carregarScripts({
        window: janela, document: documento, BroadcastChannel: janela.BroadcastChannel,
        QualAba: () => aba, sessaoDaPaginaAtiva: () => ativa,
        requisitarJson: async () => [],
        vacinacaoDados: { carregar: async () => {}, obterResumo: () => null },
        vacinacaoInterface: { revalidar: () => chamadas.push("Vacinação") },
        relatorioInterface: { revalidar: () => chamadas.push("Relatório") },
        geneticaInterface: { abrir: opcoes => chamadas.push(opcoes.manterBusca) }
    });
    app.bois = [];
    app.atualizarExibicaoRebanho = () => {};
    app.acompanharRebanho();
    async function receber(data) {
        canal.onmessage({ data });
        await new Promise(resolve => setImmediate(resolve));
    }
    await receber("rebanho");
    assert.deepEqual(chamadas, [true]);
    aba = "Relatório";
    dialog = {};
    await receber("rebanho");
    await receber("rebanho");
    documento.dispatchEvent(new Event("close"));
    assert.deepEqual(chamadas, [true]);
    dialog = null;
    documento.dispatchEvent(new Event("close"));
    assert.deepEqual(chamadas, [true, "Relatório"]);
    aba = "Vacinação";
    await receber("rebanho");
    await receber("vacinacao");
    assert.deepEqual(chamadas.slice(-2), ["Vacinação", "Vacinação"]);
    app.avisarAlteracao("vacinacao");
    ativa = false;
    app.avisarAlteracao("vacinacao");
    await receber("vacinacao");
    assert.deepEqual(chamadas, [true, "Relatório", "Vacinação", "Vacinação", "vacinacao"]);
});
