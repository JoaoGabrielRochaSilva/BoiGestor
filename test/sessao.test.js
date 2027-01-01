const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const scripts = ["comum/config", "acesso/login", "comum/navegacao"]
    .map(nome => readFileSync(join(__dirname, "../scripts", nome + ".js"), "utf8"))
    .join("\n");

function abrirAba(localStorage, fetch) {
    const destinos = [];
    const window = new EventTarget();
    window.location = { hostname: "localhost", replace: url => destinos.push(url) };
    const document = Object.assign(new EventTarget(), {
        documentElement: { hidden: false },
        querySelectorAll: () => [],
        getElementById: id => id === "formFiltroAnimais" ? new EventTarget() : null
    });
    const aba = {
        window, document, localStorage, fetch, Headers, AbortSignal, destinos,
        $: () => ({ ready: iniciar => iniciar() }),
        iniciarSistema: () => { aba.iniciou = true; },
        notificarTexto: titulo => { aba.aviso = titulo; },
        editarTela() {}, linhaDoTempo() {}, removerAnimal() {}, limparFiltro() {}
    };
    runInNewContext(scripts, aba);
    return aba;
}

function armazenamento() {
    const dados = new Map([["sessao_vacinacao", "original"]]);
    return {
        getItem: chave => dados.get(chave) ?? null,
        setItem: (chave, valor) => dados.set(chave, valor),
        removeItem: chave => dados.delete(chave),
        clear: () => dados.clear()
    };
}

function notificar(aba, key) {
    const evento = Object.assign(new Event("storage"), { key, storageArea: aba.localStorage });
    aba.window.dispatchEvent(evento);
}

test("sair redireciona todas as abas e envia apenas um logout", async () => {
    const dados = armazenamento();
    const chamadas = [];
    const servidor = async (url, opcoes) => {
        chamadas.push([url, opcoes.method, opcoes.headers.get("Authorization")]);
        return new Response(null, { status: 204 });
    };
    const abas = Array.from({ length: 3 }, () => abrirAba(dados, servidor));
    await abas[0].loginOut();
    assert.equal(dados.getItem("sessao_vacinacao"), null);
    for (const aba of abas.slice(1)) notificar(aba, "sessao_vacinacao");
    for (const aba of abas) {
        aba.document.dispatchEvent(new Event("visibilitychange"));
        assert.equal(aba.iniciou, true);
        assert.equal(aba.document.documentElement.hidden, true);
        assert.deepEqual(aba.destinos, ["Login/login.html"]);
    }
    assert.deepEqual(chamadas, [["http://localhost:3000/api/auth/logout", "POST", "Bearer original"]]);
});

test("ignora outras chaves e detecta limpeza completa do armazenamento", () => {
    const dados = armazenamento();
    const aba = abrirAba(dados);
    notificar(aba, "preferencias");
    assert.deepEqual(aba.destinos, []);
    dados.clear();
    notificar(aba, null);
    assert.deepEqual(aba.destinos, ["Login/login.html"]);
    const nova = abrirAba(dados);
    assert.ok(!nova.iniciou);
    assert.deepEqual(nova.destinos, ["Login/login.html"]);
});

test("voltar pelo histórico só restaura o conteúdo com a mesma sessão", () => {
    const dados = armazenamento();
    const aba = abrirAba(dados);
    for (const ativa of [true, false]) {
        aba.window.dispatchEvent(Object.assign(new Event("pagehide"), { persisted: true }));
        assert.equal(aba.document.documentElement.hidden, true);
        if (!ativa) dados.clear();
        aba.window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
        assert.equal(aba.document.documentElement.hidden, !ativa);
    }
    assert.deepEqual(aba.destinos, ["Login/login.html"]);
});

test("uma aba suspensa detecta a saída ao voltar a ficar visível", () => {
    const dados = armazenamento();
    const aba = abrirAba(dados);
    dados.clear();
    aba.document.dispatchEvent(new Event("visibilitychange"));
    assert.deepEqual(aba.destinos, ["Login/login.html"]);
});

test("logout atrasado não apaga a nova sessão nem permite usá-la na ficha antiga", async () => {
    const dados = armazenamento();
    let concluirLogout;
    const aba = abrirAba(dados, () => new Promise(resolve => { concluirLogout = resolve; }));
    const outra = abrirAba(dados);
    const saida = aba.loginOut();
    dados.setItem("sessao_vacinacao", "nova");
    assert.throws(() => outra.requisitarComSessao("/bois"), /Sessão encerrada/);
    notificar(outra, "sessao_vacinacao");
    concluirLogout(new Response(null, { status: 204 }));
    await saida;
    assert.equal(dados.getItem("sessao_vacinacao"), "nova");
    assert.deepEqual(outra.destinos, ["Login/login.html"]);
    assert.deepEqual(aba.destinos, ["Login/login.html"]);
});

test("falha de rede mantém a sessão e avisa que a saída não foi confirmada", async () => {
    const dados = armazenamento();
    const aba = abrirAba(dados, async () => { throw new Error("Sem rede"); });
    await aba.loginOut();
    assert.equal(aba.aviso, "Erro ao sair");
    assert.equal(dados.getItem("sessao_vacinacao"), "original");
    assert.deepEqual(aba.destinos, []);
});

test("a primeira recusa de sessão oculta todas as abas mesmo sem corpo JSON", async () => {
    const dados = armazenamento();
    const primeira = abrirAba(dados, async () => new Response(null, { status: 401 }));
    const segunda = abrirAba(dados);
    await assert.rejects(primeira.requisitarJson("/matrizes/opcoes"), { status: 401 });
    assert.equal(dados.getItem("sessao_vacinacao"), null);
    notificar(segunda, "sessao_vacinacao");
    for (const aba of [primeira, segunda]) {
        assert.equal(aba.document.documentElement.hidden, true);
        assert.deepEqual(aba.destinos, ["Login/login.html"]);
    }
});

test("uma recusa atrasada não encerra o login mais recente", async () => {
    const dados = armazenamento();
    let concluir;
    const aba = abrirAba(dados, () => new Promise(resolve => { concluir = resolve; }));
    const consulta = aba.requisitarJson("/vacinacao");
    dados.setItem("sessao_vacinacao", "nova");
    const nova = abrirAba(dados);
    concluir(new Response(null, { status: 401 }));
    await assert.rejects(consulta, { status: 401 });
    assert.equal(dados.getItem("sessao_vacinacao"), "nova");
    assert.deepEqual(aba.destinos, ["Login/login.html"]);
    assert.deepEqual(nova.destinos, []);
});

test("erro de login e falta de permissão não encerram a sessão", async () => {
    const dados = armazenamento();
    const aba = abrirAba(dados, async url => new Response(null, { status: url.endsWith("/login") ? 401 : 403 }));
    await assert.rejects(aba.requisitarJson("/auth/login", { autenticada: false }), { status: 401 });
    await assert.rejects(aba.requisitarJson("/relatorios"), { status: 403 });
    assert.equal(dados.getItem("sessao_vacinacao"), "original");
    assert.deepEqual(aba.destinos, []);
});
