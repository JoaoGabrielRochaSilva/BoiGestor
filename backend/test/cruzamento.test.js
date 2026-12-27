const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validarComposicao, combinar, estimar, resumo, parentesco } = require("../services/cruzamentoService");

const nelore = [{ raca: "Nelore", percentual: 100 }];
const angus = [{ raca: "Angus", percentual: 100 }];

test("valida composições parciais e rejeita duplicatas, valores inválidos e excesso de 100%", () => {
    assert.deepEqual(validarComposicao(nelore), { composicao: nelore });
    assert.deepEqual(validarComposicao(null), { composicao: null });
    assert.ok(validarComposicao([{ raca: "Gir", percentual: 37.5 }]).composicao);
    for (const percentual of [0, -1, 101, "50", NaN, 0.00001]) {
        assert.ok(validarComposicao([{ raca: "Gir", percentual }]).erro);
    }
    assert.ok(validarComposicao([...nelore, ...angus]).erro);
    assert.ok(validarComposicao([{ raca: "  Nélore ", percentual: 20 }, { raca: "nelore", percentual: 80 }]).erro);
});

test("combina as duas metades, preserva lacunas e recalcula após corrigir um ancestral", () => {
    const indice = new Map([
        ["pai", { composicao: nelore }], ["avo", { composicao: angus }],
        ["mae", { paiId: "avo", raca: "Angus" }], ["cria", { paiId: "pai", maeId: "mae" }]
    ]);
    assert.equal(resumo(estimar("cria", indice)).desconhecido, 25);
    indice.get("mae").maeId = "outra";
    indice.set("outra", { composicao: [{ raca: "NELORE", percentual: 100 }] });
    assert.deepEqual(estimar("cria", indice), [{ raca: "Nelore", percentual: 75 }, { raca: "Angus", percentual: 25 }]);
    indice.get("cria").composicao = angus;
    assert.deepEqual(estimar("cria", indice), angus);
    assert.deepEqual(combinar(angus, angus), angus);
    assert.equal(resumo(estimar("ausente", indice)).desconhecido, 100);
});

test("distingue irmãos, meio-irmãos, parentes diretos e ancestrais compartilhados", () => {
    const familia = new Map([
        ["avo", {}], ["pai", { paiId: "avo" }], ["mae", {}], ["outra", {}],
        ["a", { paiId: "pai", maeId: "mae" }], ["b", { paiId: "pai", maeId: "mae" }]
    ]);
    const relacao = (a, b) => parentesco(a, b, familia).relacao;
    assert.equal(relacao("a", "b"), "Irmãos completos");
    assert.equal(relacao("pai", "b"), "Pai e filha");
    assert.equal(relacao("a", "mae"), "Mãe e filho");
    assert.equal(relacao("avo", "b"), "Avô e neta");
    familia.get("b").maeId = "outra";
    assert.equal(relacao("a", "b"), "Meio-irmãos");
    familia.get("b").paiId = "avo";
    assert.equal(relacao("a", "b"), "Ancestrais em comum");
});

test("só indica ausência de vínculo com três gerações completas nos dois ramos", () => {
    const indice = new Map();
    function ramo(id, nivel) {
        indice.set(id, {});
        if (!nivel) return;
        indice.set(id, { paiId: id + "p", maeId: id + "m" });
        ramo(id + "p", nivel - 1);
        ramo(id + "m", nivel - 1);
    }
    ramo("a", 3);
    ramo("b", 3);
    assert.equal(parentesco("a", "b", indice).situacao, "semVinculo");
    indice.delete("bppm");
    assert.equal(parentesco("a", "b", indice).situacao, "incompleto");
});

test("mostra o erro de composição na seleção do familiar externo", () => {
    const { validarGenealogia } = require("../services/validacaoGenealogia");
    const erro = validarGenealogia({ maeId: { nome: "Externa", composicao: [...angus, ...nelore] } }, {});
    assert.equal(erro.campo, "maeId");
    assert.match(erro.erro, /100%/);
});
