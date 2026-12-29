const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resumo, validarInicial } = require("../services/lactacaoService");

const parto = { _id: "primeiro", tipo: "parto", data: "2024-02-28" };
const ficha = { inicial: { situacao: "novilha" }, secagens: [{ partoId: "primeiro", data: "2024-12-01" }] };

test("distingue novilha, lactação e secagem na data de corte, inclusive no ano bissexto", () => {
    const consultar = fim => resumo([parto], ficha, fim, "2025-01-30");
    assert.equal(consultar("2024-02-27").situacao, "novilha");
    assert.equal(consultar("2024-02-28").dias, 1);
    assert.equal(consultar("2024-03-01").dias, 3);
    assert.deepEqual(consultar("2024-11-30"), { situacao: "lactacao", dias: 277, previsao: "2024-12-01" });
    assert.deepEqual(consultar("2024-12-01"), { situacao: "seca", dias: null, previsao: null });
    assert.equal(resumo([], undefined, "2024-12-01").situacao, "desconhecida");
});

test("um novo parto delimita a produção sem inventar uma secagem ou contar o dia duas vezes", () => {
    const eventos = [parto, { _id: "segundo", tipo: "parto", data: "2025-02-01" }];
    const medidas = [{ data: "2024-02-27", valor: 100 }, { data: "2025-01-31", valor: 10 },
        { data: "2025-02-01", valor: 12 }, { data: "2025-02-02", valor: 3 }];
    const { ciclos } = resumo(eventos, undefined, "2025-02-01", null, medidas);
    assert.deepEqual(ciclos.map(c => c.litros), [10, 12]);
    assert.equal(ciclos[0].secagem, null);
    assert.equal(ciclos[0].encerrado, true);
    assert.equal(ciclos[1].encerrado, false);
});

test("valida tipo, nascimento, data civil e ordem das datas na situação inicial", () => {
    const animal = { tipo: "Leiteira", nascimento: "2020-01-01" };
    const inicial = { situacao: "seca", inicio: "2024-02-29", secagem: "2024-10-01" };
    assert.deepEqual(validarInicial(inicial, animal), inicial);
    assert.throws(() => validarInicial(inicial, { tipo: "Matriz" }), { status: 400 });
    for (const campos of [{ inicio: animal.nascimento }, { inicio: "2023-02-29" }, { secagem: inicial.inicio },
        { secagem: "2999-01-01" }, { situacao: "novilha" }, { situacao: "lactacao" }]) {
        assert.throws(() => validarInicial({ ...inicial, ...campos }, animal), { status: 400 });
    }
});

test("a agenda inclui atrasadas e os próximos 30 dias, e a média considera apenas lactantes com dados", () => {
    const { indicadores } = require("../services/lactacaoService");
    const { agenda, totais, media } = indicadores([
        { id: "1", lactacao: { situacao: "lactacao", previsao: "2025-01-31" }, indicador: 12 },
        { id: "2", lactacao: { situacao: "lactacao", previsao: "2024-12-28" }, indicador: 18 },
        { id: "3", lactacao: { situacao: "lactacao", previsao: "2025-02-01" }, indicador: null },
        { id: "4", lactacao: { situacao: "seca" }, indicador: 25 },
        { id: "5", lactacao: { situacao: "desconhecida" }, indicador: 7 }
    ], "2025-01-01");
    assert.deepEqual(agenda.map(a => a.id), ["2", "1"]);
    assert.equal(media, 15);
    assert.deepEqual(totais, { total: 5, lactacao: 3, seca: 1, novilha: 0, desconhecida: 1 });
});

test("aplica os limites de idade e intervalo também no parto inicial e na fronteira entre ciclos", () => {
    const { erroPartos } = require("../services/integridadeAnimal");
    const animal = { tipo: "Leiteira", nascimento: "2023-01-01" };
    const inicial = { situacao: "lactacao", inicio: "2023-12-31" };
    assert.throws(() => validarInicial(inicial, animal), { status: 400, campo: "inicio" });
    const inicio = "2024-01-01";
    assert.equal(validarInicial({ ...inicial, inicio }, animal).inicio, inicio);
    assert.ok(erroPartos(null, [inicio, "2024-06-28"]));
    assert.equal(erroPartos(null, [inicio, "2024-06-29"]), undefined);
});

test("não atribui medições antigas sem ciclo a uma lactação posterior", () => {
    const { ciclos, semCiclo } = resumo([parto], undefined, "2024-04-01", null, [
        { data: "2024-02-20", valor: 15 }, { data: "2024-02-29", valor: 20 }, { data: "2024-05-01", valor: 35 }
    ]);
    assert.equal(ciclos[0].litros, 20);
    assert.deepEqual(semCiclo, { quantidade: 1, litros: 15 });
});
