const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

function elemento(...childNodes) {
    return {
        childNodes,
        get firstChild() { return this.childNodes[0]; },
        replaceChildren(...nos) { this.childNodes = nos; },
        setAttribute(nome, valor) { this[nome] = valor; },
        removeAttribute(nome) { delete this[nome]; }
    };
}

const script = readFileSync(join(__dirname, "../scripts/comum/notificacoes.js"), "utf8");
const iniciarAcaoBotao = runInNewContext(script + "\niniciarAcaoBotao", {
    document: { createElement: () => elemento() }
});

test("só a consulta de parentesco atual libera o envio e o cancelamento restaura o botão", async () => {
    const salvar = elemento("Salvar evento");
    const reprodutor = { value: "a" };
    const form = {
        elements: { matriz: { value: "m" }, reprodutor, confirmarParentesco: { parentElement: {} } },
        querySelector: () => salvar
    };
    const consultas = [];
    const codigo = readFileSync(join(__dirname, "../scripts/genetica/cruzamentoInterface.js"), "utf8");
    const cruzamento = runInNewContext(codigo + "\ncruzamentoInterface", {
        AbortController, iniciarAcaoBotao,
        document: { getElementById: id => id === "formEventoMatrizes" ? form : {}, addEventListener() {} },
        geneticaDados: { simular: () => new Promise((resolve, reject) => consultas.push(reject)) }
    });
    const anterior = cruzamento.conferirCobertura(form);
    reprodutor.value = "b";
    const atual = cruzamento.conferirCobertura(form);
    consultas[0](new Error("Cancelada"));
    await anterior;
    assert.equal(salvar.disabled, true);
    assert.equal(salvar["aria-busy"], "true");
    consultas[1](new Error("Sem conexão"));
    await atual;
    assert.equal(salvar.disabled, false);
    assert.deepEqual(salvar.childNodes, ["Salvar evento"]);
    const pendente = cruzamento.conferirCobertura(form);
    cruzamento.limparAlerta();
    assert.equal(salvar.disabled, false);
    consultas[2](new Error("Cancelada"));
    await pendente;
    assert.equal(salvar["aria-busy"], undefined);
});

test("a ação bloqueia o botão e restaura o ícone e o rótulo originais", () => {
    const icone = elemento();
    const botao = elemento(icone, " Entrar");
    const restaurar = iniciarAcaoBotao(botao, "Entrando…");
    assert.equal(botao.disabled, true);
    assert.equal(botao["aria-busy"], "true");
    assert.match(botao.firstChild.className, /fa-rotate/);
    assert.equal(botao.firstChild["aria-hidden"], "true");
    assert.equal(botao.childNodes[1], " Entrando…");
    restaurar();
    assert.equal(botao.disabled, false);
    assert.equal(botao["aria-busy"], undefined);
    assert.equal(botao.firstChild, icone);
    assert.equal(botao.childNodes[1], " Entrar");
});

test("o fim de uma consulta cancelada não libera o botão da consulta seguinte", () => {
    const botao = elemento("Aplicar");
    const controle = new AbortController();
    const anterior = iniciarAcaoBotao(botao, "Aplicando…", controle.signal);
    controle.abort();
    assert.equal(botao.disabled, false);
    const atual = iniciarAcaoBotao(botao, "Aplicando…");
    anterior();
    assert.equal(botao.disabled, true);
    atual();
    assert.deepEqual(botao.childNodes, ["Aplicar"]);
});

test("corrigir ou deixar o filtro fecha apenas o aviso do próprio formulário", () => {
    const mensagem = {
        dataset: {}, replaceChildren() {}, matches() { return this.aberta; },
        hidePopover() { this.aberta = false; }, showPopover() { this.aberta = true; }
    };
    const principal = { append() {} };
    const app = {
        clearTimeout,
        document: {
            querySelector: seletor => seletor === "main" ? principal : mensagem,
            createElement: () => ({
                ...elemento(), classList: { add() {} }, append() {}, addEventListener() {}
            })
        }
    };
    runInNewContext(script, app);
    const campo = { name: "fim", value: "2026-12-31", willValidate: true,
        closest: () => null, getClientRects: () => [1], focus() {} };
    const form = { elements: Object.assign([campo], { namedItem: () => campo }), closest: () => null };
    const invalido = () => app.validarFormulario(form, { fim: () => "Período inválido" });
    assert.equal(invalido(), false);
    assert.equal(mensagem.aberta, true);
    assert.equal(app.validarFormulario(form), true);
    assert.equal(mensagem.aberta, false);
    invalido();
    app.fecharAvisoFormulario(form);
    assert.equal(mensagem.aberta, false);
    invalido();
    app.notificarTexto("Falha de rede", "Tente novamente", "erro");
    app.fecharAvisoFormulario(form);
    assert.equal(app.validarFormulario(form), true);
    assert.equal(mensagem.aberta, true);
});

for (const lote of [false, true]) {
    test(`exclusão ${lote ? "em lote" : "individual"} bloqueia fechamento e reenvio até a resposta`, async () => {
        const controles = new Map();
        function controle(id) {
            if (!controles.has(id)) controles.set(id, Object.assign(elemento(), {
                eventos: {}, focus() {}, append() {},
                addEventListener(tipo, acao) { this.eventos[tipo] = acao; },
                showModal() { this.open = true; },
                querySelector: controle, closest: controle
            }));
            return controles.get(id);
        }
        const sufixo = lote ? "Lote" : "Arquivo";
        const form = controle("formExclusao" + sufixo);
        const campo = controle("campo");
        form.elements = { aceite: campo, confirmacao: campo };
        const dialogo = controle(lote ? "excluirArquivadosLote" : "excluirArquivado");
        const fechar = controle("[command=close]");
        const cancelar = controle("cancelarExclusao" + sufixo);
        const botao = controle("[type=submit]");
        const animal = { id: "1", ID: "01" };
        const totais = { historico: 0, pesagens: 0, canceladas: 0, lotes: 0 };
        let concluir;
        let envios = 0;
        function enviar() {
            envios++;
            return new Promise(resolve => { concluir = resolve; });
        }
        const nome = lote ? "exclusaoLoteInterface" : "exclusaoArquivadoInterface";
        const codigo = readFileSync(join(__dirname, "../scripts/rebanho/arquivados/" + nome + ".js"), "utf8");
        const interfaceExclusao = runInNewContext(codigo + "\n" + nome, {
            AbortController, iniciarAcaoBotao, sessaoDaPaginaAtiva: () => true, atualizarTabela() {},
            document: { getElementById: controle, createElement: () => ({ append() {} }) },
            arquivadosDados: {
                impactoExclusao: () => ({ bloqueios: [], quantidades: totais }),
                analisarExclusaoLote: () => ({ elegiveis: [animal], bloqueados: [], totais }),
                excluirLote: enviar,
                async excluirPermanentemente() { await enviar(); throw new Error("Conflito"); }
            }
        });
        interfaceExclusao.iniciar();
        await interfaceExclusao.abrir(lote ? [animal] : animal, false);
        assert.equal(botao.disabled, true);
        if (lote) {
            controle("avancarExclusaoLote").eventos.click();
            campo.value = "EXCLUIR 1 ANIMAL";
            campo.eventos.input();
        } else {
            campo.checked = true;
            campo.eventos.change();
        }
        assert.equal(botao.disabled, false);
        const evento = { preventDefault() {} };
        const pendente = form.eventos.submit(evento);
        await form.eventos.submit(evento);
        assert.equal(envios, 1);
        for (const item of [fechar, cancelar, campo, botao]) assert.equal(item.disabled, true);
        assert.equal(botao["aria-busy"], "true");
        assert.match(botao.firstChild.className, /fa-spin/);
        let bloqueado = false;
        dialogo.eventos.cancel({ preventDefault() { bloqueado = true; } });
        assert.equal(bloqueado, true);
        concluir({ resultados: [], interrupcao: "Conflito", pendentes: 1 });
        await pendente;
        assert.equal(botao["aria-busy"], undefined);
        assert.equal(botao.hidden, true);
        assert.equal(botao.disabled, true);
        assert.equal(fechar.disabled, false);
        assert.equal(cancelar.disabled, false);
    });
}
