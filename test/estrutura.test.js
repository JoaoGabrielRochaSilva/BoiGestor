const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync, statSync } = require("node:fs");
const { dirname, join, resolve } = require("node:path");

const raiz = join(__dirname, "..");
const paginas = ["index.html", "Login/login.html", "Login/cadastro.html"];

test("os caminhos das páginas, importações CSS e imagens resolvem a partir de cada arquivo", () => {
    const visitados = new Set();
    function conferir(arquivo) {
        if (visitados.has(arquivo)) return;
        visitados.add(arquivo);
        const html = arquivo.endsWith(".html");
        const referencias = html ? /(?:src|href)="([^"]+)"/g : /url\(["']?([^"')]+)["']?\)/g;
        for (const [, caminho] of readFileSync(arquivo, "utf8").matchAll(referencias)) {
            if (/^(https?:|data:|#)/.test(caminho)) continue;
            const destino = resolve(dirname(arquivo), decodeURIComponent(caminho));
            assert.ok(statSync(destino, { throwIfNoEntry: false })?.isFile(), caminho + " em " + arquivo);
            if (destino.endsWith(".css")) conferir(destino);
        }
    }
    for (const pagina of paginas) conferir(join(raiz, pagina));
});

test("todos os diálogos apontam para títulos existentes e os IDs são únicos", () => {
    const pagina = readFileSync(join(raiz, "index.html"), "utf8");
    const ids = [...pagina.matchAll(/\sid="([^"]+)"/g)].map(item => item[1]);
    assert.equal(ids.length, new Set(ids).size);
    for (const [dialogo] of pagina.matchAll(/<dialog\b[^>]*>/g)) {
        const titulo = dialogo.match(/aria-labelledby="([^"]+)"/)?.[1];
        assert.ok(ids.includes(titulo), dialogo);
    }
});

test("as páginas de acesso começam com o envio bloqueado até instalar o tratamento do formulário", () => {
    for (const arquivo of paginas.slice(1)) {
        const pagina = readFileSync(join(raiz, arquivo), "utf8");
        assert.match(pagina, /<button[^>]+type="submit"[^>]+disabled/);
        assert.match(pagina, /form-action 'none'/);
    }
});
