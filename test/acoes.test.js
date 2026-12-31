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

const script = readFileSync(join(__dirname, "../scripts/notificacoes.js"), "utf8");
const iniciarAcaoBotao = runInNewContext(script + "\niniciarAcaoBotao", {
    document: { createElement: () => elemento() }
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
