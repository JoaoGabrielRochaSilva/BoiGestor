const { test } = require("node:test");
const assert = require("node:assert/strict");
const { contaTeste } = require("../integration/contaTeste.cjs");

const local = "http://127.0.0.1:5501/Login/login.html";
const publicado = "https://joaogabrielrochasilva.github.io/BoiGestor/Login/login.html";

test("a escolha do ambiente é explícita e antecede a leitura da conta de teste", () => {
    const ler = () => assert.fail("Não deveria consultar as variáveis");
    for (const [ambiente, pagina] of [["local", publicado], ["producao", local], ["", local]]) {
        assert.throws(() => contaTeste(ambiente, pagina, ler), /ambiente de teste/);
    }
});

test("a conta de teste nunca mistura variáveis de ambientes diferentes", () => {
    const parcial = () => "USER_LOCAL=A\nSENHA_LOCAL=B\nUSER_PRODUCAO=C";
    assert.throws(() => contaTeste("producao", publicado, parcial), /incompleta/);
    assert.deepEqual(contaTeste("local", local, parcial), { usuario: "A", senha: "B" });
    for (const nome of ["PRODUCAO", "PRODUÇÃO", "PRODUÇÂO"]) {
        const ler = () => `USER_${nome}=C\nSENHA_${nome}="Dç"`;
        assert.deepEqual(contaTeste("producao", publicado, ler), { usuario: "C", senha: "Dç" });
        assert.throws(() => contaTeste("local", local, ler), /incompleta/);
    }
});
