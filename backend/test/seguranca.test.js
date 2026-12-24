const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, mock, test } = require("node:test");
const bcrypt = require("bcrypt");
const { ObjectId } = require("mongodb");
const usuarioDAO = require("../models/usuarioDAO");
const sessaoDAO = require("../models/sessaoDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");

const usuario = {
    _id: new ObjectId(),
    username: "pecuarista",
    nome: "Conta de teste",
    email: "conta@example.test"
};
const credenciais = { usuario: usuario.username, senha: "senha-de-teste" };
const sessoes = new Map();
const origemPublicada = "https://joaogabrielrochasilva.github.io";
let servidor;
let url;

before(async () => {
    usuario.senha = await bcrypt.hash(credenciais.senha, 4);
    mock.method(usuarioDAO, "buscarPorUsuario", async nome => nome === usuario.username ? usuario : null);
    mock.method(usuarioDAO, "buscarPorId", async id => id === usuario._id.toString() ? usuario : null);
    mock.method(usuarioDAO, "existe", async id => id === usuario._id.toString());

    mock.method(sessaoDAO, "cadastrar", async (hash, id, validade) => {
        sessoes.set(hash, { usuario_id: id, validade });
    });
    mock.method(sessaoDAO, "buscarAtiva", async hash => {
        const sessao = sessoes.get(hash);
        return sessao?.validade > new Date() ? sessao : null;
    });
    mock.method(sessaoDAO, "remover", async hash => sessoes.delete(hash));

    const renderAnterior = process.env.RENDER;
    process.env.RENDER = "true";
    try {
        servidor = require("../server").listen(0, "127.0.0.1");
    } finally {
        if (renderAnterior === undefined) delete process.env.RENDER;
        else process.env.RENDER = renderAnterior;
    }
    await once(servidor, "listening");
    url = `http://127.0.0.1:${servidor.address().port}/api`;
});

after(async () => {
    if (servidor) await new Promise(resolve => servidor.close(resolve));
    mock.restoreAll();
});

function post(rota, dados, headers = {}) {
    return fetch(url + rota, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(dados)
    });
}

async function conferirErro(resposta, status, mensagem, campo) {
    assert.equal(resposta.status, status);
    assert.match(resposta.headers.get("content-type"), /application\/json/);
    const erro = await resposta.json();
    assert.deepEqual(Object.keys(erro).sort(), campo ? ["campo", "message", "success"] : ["message", "success"]);
    assert.equal(erro.success, false);
    assert.match(erro.message, mensagem);
    assert.equal(erro.campo, campo);
}

test("aplica Helmet e aceita apenas origens autorizadas em produção", async () => {
    const preflight = await fetch(url + "/bois", {
        method: "OPTIONS",
        headers: {
            Origin: origemPublicada,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type"
        }
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"), origemPublicada);
    assert.match(preflight.headers.get("Access-Control-Allow-Headers"), /Authorization/);
    assert.equal(preflight.headers.get("X-Content-Type-Options"), "nosniff");
    assert.ok(preflight.headers.has("Strict-Transport-Security"));
    assert.equal(preflight.headers.get("Cache-Control"), "no-store");
    assert.equal(preflight.headers.get("X-Powered-By"), null);

    const negada = await post("/usuarios", {}, { Origin: "https://outro.example" });
    assert.equal(negada.headers.get("Access-Control-Allow-Origin"), null);
    await conferirErro(negada, 403, /Origem não autorizada/);
});

test("responde em JSON a erros de entrada e de roteamento", async () => {
    const headers = { "Content-Type": "application/json" };
    for (const [body, status, mensagem] of [
        ["{", 400, /JSON válido/],
        [JSON.stringify("x".repeat(105_000)), 413, /tamanho permitido/]
    ]) {
        const resposta = await fetch(url + "/auth/login", { method: "POST", headers, body });
        await conferirErro(resposta, status, mensagem);
    }
    await conferirErro(await post("/auth/login", { usuario: {}, senha: "teste" }), 400, /Informe o usuário/);
    await conferirErro(await fetch(url + "/inexistente"), 404, /operação não está disponível/);
    await conferirErro(await fetch(url + "/bois"), 401, /Entre novamente/);
    await conferirErro(await post("/usuarios", { username: "teste" }), 400, /campos obrigatórios/);
});

test("isola contas e valida sessão, expiração e logout", async t => {
    const login = await post("/auth/login", credenciais, { Origin: origemPublicada });
    assert.equal(login.status, 200);
    const { token, usuario: perfil } = await login.json();
    const headers = { Authorization: `Bearer ${token}` };
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal(perfil.senha, undefined);
    assert.equal(sessoes.has(token), false);

    const lista = await fetch(url + "/usuarios", { headers });
    assert.equal(lista.status, 200);
    assert.deepEqual(await lista.json(), [perfil]);
    await conferirErro(await fetch(url + "/usuarios/" + new ObjectId(), { headers }), 403, /própria conta/);
    await conferirErro(await post("/bois", {}, headers), 400, /campos obrigatórios/, "nome");
    await conferirErro(await fetch(url + "/historico/invalido", { headers }), 400, /ID de animal válido/);
    await conferirErro(await fetch(url + "/vacinacao/inexistente", { headers }), 404, /vacinação/);
    await conferirErro(await post("/vacinacao/vacinas", {}, headers), 400, /Informe o nome da vacina/);
    await conferirErro(await post("/usuarios", {
        ...perfil, senha: credenciais.senha
    }), 409, /já está cadastrado/);

    t.mock.method(console, "error", () => {});
    t.mock.method(vacinacaoDAO, "listar", async () => { throw new Error("diagnóstico interno"); });
    await conferirErro(await fetch(url + "/vacinacao", { headers }), 500, /^Não foi possível concluir a operação de vacinação\.$/);

    const sessao = [...sessoes.values()][0];
    sessao.validade = new Date(0);
    await conferirErro(await fetch(url + "/usuarios", { headers }), 401, /Entre novamente/);
    sessao.validade = new Date(Date.now() + 60_000);

    for (let tentativa = 0; tentativa < 2; tentativa++) {
        const logout = await post("/auth/logout", {}, headers);
        assert.equal(logout.status, 204);
    }
    assert.equal(sessoes.size, 0);
    await conferirErro(await fetch(url + "/usuarios", { headers }), 401, /Entre novamente/);
});

test("limita login e cadastro separadamente por IP", async () => {
    const headers = { "X-Forwarded-For": "192.0.2.10" };
    for (let tentativa = 0; tentativa < 20; tentativa++) {
        await conferirErro(await post("/auth/login", { usuario: "desconhecido", senha: "teste" }, headers), 401, /inválidos/);
    }

    const bloqueioLogin = await post("/auth/login", credenciais, headers);
    assert.ok(Number(bloqueioLogin.headers.get("Retry-After")) > 0);
    await conferirErro(bloqueioLogin, 429, /tentativas de login/);

    for (let tentativa = 0; tentativa < 10; tentativa++) {
        await conferirErro(await post("/usuarios", {}, headers), 400, /campos obrigatórios/);
    }
    await conferirErro(await post("/usuarios", {}, headers), 429, /tentativas de cadastro/);

    const outroIp = { "X-Forwarded-For": "192.0.2.11" };
    assert.equal((await post("/auth/login", credenciais, outroIp)).status, 200);
});
