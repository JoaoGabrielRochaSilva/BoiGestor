const assert = require("node:assert/strict");
const { test } = require("node:test");
const { coeficiente } = require("../services/consanguinidadeService");
const { medirCria, montar, evolucaoRacial } = require("../services/descendentesService");

test("calcula F em linhagens diretas, colaterais e com antepassado consanguíneo", () => {
    const indice = new Map([
        ["p", {}], ["m", {}], ["a", { paiId: "p", maeId: "m" }],
        ["b", { paiId: "p", maeId: "m" }], ["c", { paiId: "p" }],
        ["d", { paiId: "a", maeId: "b" }], ["e", { paiId: "d" }], ["f", { paiId: "d" }],
        ["g", { paiId: "a" }], ["h", { maeId: "b" }]
    ]);
    assert.equal(coeficiente("p", "m", indice), 0);
    assert.equal(coeficiente("p", "a", indice), 0.25);
    assert.equal(coeficiente("a", "b", indice), 0.25);
    assert.equal(coeficiente("a", "c", indice), 0.125);
    assert.equal(coeficiente("g", "h", indice), 0.0625);
    assert.equal(coeficiente("e", "f", indice), 0.15625);
    assert.equal(coeficiente("p", "ausente", indice), null);
});

const nascimento = "2025-01-01";
const cria = { _id: "c", nascimento, paiId: "p", maeId: "m", sexo: "Fêmea" };
const medida = (dias, valor) => ({
    data: new Date(Date.parse(nascimento) + dias * 86400000).toISOString().slice(0, 10), valor
});

test("usa pesagens reais e descarta datas anteriores ao nascimento", () => {
    const dados = medirCria(cria, [medida(-1, 1), medida(0, 30), medida(205, 235)]);
    assert.equal(dados.pesoInicial, 30);
    assert.equal(dados.peso205, 235);
    assert.equal(dados.interpolado, false);
    assert.equal(dados.gmd, 1);
});

test("separa desmama e pesagens de referência quando a data de nascimento é estimada", () => {
    const desmama = { data: "2025-06-10", peso: 189 };
    const dados = medirCria({ ...cria, desmama, precisaoNascimento: "estimado" }, [medida(-10, 10), medida(0, 30), medida(205, 235)]);
    assert.equal(dados.pesoInicial, null);
    assert.equal(dados.peso205, null);
    assert.deepEqual(dados.desmama, desmama);
    assert.equal(dados.gmd, 1);
});

test("interpola apenas quando duas medidas próximas cercam o dia 205", () => {
    const dados = medirCria(cria, [medida(195, 190), medida(225, 220)]);
    assert.equal(dados.peso205, 200);
    assert.equal(dados.interpolado, true);
    assert.equal(dados.pesoInicial, null);
    assert.equal(medirCria(cria, [medida(174, 180), medida(210, 200)]).peso205, null);
    assert.equal(medirCria(cria, [medida(200, 190)]).gmd, null);
    assert.equal(medirCria({ ...cria, nascimento: null }, [medida(205, 200)]).peso205, null);
});

const indice = new Map([
    ["p", { _id: "p", origem: "externo", composicao: [{ raca: "Gir", percentual: 100 }] }],
    ["m", { _id: "m", tipo: "Matriz" }], ["c", cria],
    ["d", { _id: "d", origem: "arquivado", maeId: "m", nascimento }],
    ["e", { _id: "e", nascimento: "2024-01-01", maeId: "m" }]
]);

test("separa eventos e filiação, filtra por ano e não trata lacunas como peso zero", () => {
    const pesagens = new Map([["c", [medida(0, 35), medida(205, 240)]]]);
    const eventos = ["2024-01-01", nascimento].map(data => ({ matriz_id: "m", data }));
    const { matrizes, reprodutores } = montar(indice, pesagens, eventos, "2025");
    assert.equal(matrizes[0].crias.length, 2);
    assert.deepEqual(matrizes[0].peso205, { valor: 240, amostra: 1 });
    assert.equal(matrizes[0].partos, 1);
    assert.equal(matrizes[0].intervalo.valor, null);
    assert.equal(montar(indice, pesagens, eventos).matrizes[0].intervalo.valor, 366);
    assert.equal(reprodutores[0].femeas, 1);
});

test("compara as safras de nascimento sem contar externos nem redistribuir a parcela desconhecida", () => {
    const { serie, semData } = evolucaoRacial(indice);
    assert.equal(semData, 1);
    assert.deepEqual(serie.map(item => item.ano), ["2024", "2025"]);
    assert.equal(serie[1].quantidade, 2);
    assert.equal(serie[1].desconhecido, 75);
    assert.equal(serie[1].racas[0].percentual, 25);
});
