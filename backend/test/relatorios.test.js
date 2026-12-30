const assert = require("node:assert/strict");
const { once } = require("node:events");
const { after, before, mock, test } = require("node:test");
const { ObjectId } = require("mongodb");
const boiDAO = require("../models/boiDAO");
const historicoDAO = require("../models/historicoDAO");
const database = require("../config/database");
const relatorioDAO = require("../models/relatorioDAO");
const sessaoDAO = require("../models/sessaoDAO");
const usuarioDAO = require("../models/usuarioDAO");
const { montarRelatorio, pesagensPorAnimal, resumirMetas } = require("../services/relatorioService");
const { finalidadeAnimal, tipoDeCadastro } = require("../utils/tipoAnimal");

const usuarioId = new ObjectId().toString();
const loteId = new ObjectId().toString();
const animalId = new ObjectId().toString();
const terceiroId = new ObjectId().toString();
const inicio = "2026-11-01";
const fim = "2026-12-01";
const token = "a".repeat(64);
const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
let servidor;
let url;

function animal(id = animalId, meta = null) {
    return { id, nome: "Animal " + id, loteId, meta, dieta: "" };
}

function registro(tipo, data, campos) {
    return { tipo, data, alvo_id: animalId, ...campos };
}

test("deriva a finalidade do tipo, com compatibilidade para cadastros legados", () => {
    assert.equal(finalidadeAnimal({ tipo: " Terminação " }), "engorda");
    assert.equal(finalidadeAnimal({ tipo: "Vaca leiteira" }), "leite");
    assert.equal(finalidadeAnimal({ tipo: "Reprodutor" }), "reprodutor");
    assert.equal(finalidadeAnimal({ tipo: "Matriz" }), null);
    assert.equal(finalidadeAnimal({ tipo: "Corte", relatorio: { finalidade: "leite" } }), "engorda");
    assert.equal(finalidadeAnimal({ tipo: "Leiteira", relatorio: { finalidade: "reprodutor" } }), "leite");
    assert.equal(tipoDeCadastro("leiteira"), "Leiteira");
    assert.equal(tipoDeCadastro("Matriz"), "Matriz");
});

test("engorda usa pesagens em dias distintos e desconsidera edições que não mudaram o peso", () => {
    const historico = [
        { boi_id: animalId, peso: 355, data_alteracao: new Date(inicio) },
        { boi_id: animalId, peso: 360, data_alteracao: new Date(inicio), data_registro: inicio },
        { boi_id: animalId, data_alteracao: new Date("2026-11-02T00:10:00Z"),
            dados_antigos: { peso: 340 }, dados_novos: { peso: 360 } },
        { boi_id: animalId, data_alteracao: new Date("2026-11-03T13:00:00Z"),
            dados_antigos: { peso: 360 }, dados_novos: { peso: 360 } },
        { boi_id: animalId, peso: 384, data_alteracao: new Date(fim), data_registro: fim },
        { boi_id: animalId, tipo_registro: "edicao", data_alteracao: new Date(fim),
            dados_antigos: { peso: 384 }, dados_novos: { peso: 400 } },
        { boi_id: terceiroId, peso: 346, data_alteracao: new Date(fim) }
    ];
    const pesagens = pesagensPorAnimal(historico, inicio, fim, "America/Sao_Paulo");
    const relatorio = montarRelatorio({
        animais: [animal(), animal(terceiroId)], lotes: [{ id: loteId, meta: 0.75 }],
        finalidade: "engorda", pesagens, registros: []
    });
    assert.equal(relatorio.linhas[0].primeira.valor, 360);
    assert.equal(relatorio.linhas[0].ultima.valor, 384);
    assert.equal(relatorio.linhas[0].indicador, 0.8);
    assert.equal(relatorio.linhas[0].situacao, "Meta atingida");
    assert.equal(relatorio.linhas[1].situacao, "Pesagem insuficiente");
    assert.equal(relatorio.indicador, 0.8);
    assert.deepEqual(relatorio.serie.map(ponto => ponto.animais), [1, 2]);
});

test("leite calcula média dos dias medidos, preserva a meta individual e separa o trato do lote", () => {
    const resultado = montarRelatorio({
        animais: [animal(animalId, 18.5), animal(terceiroId)],
        lotes: [{ id: loteId, meta: 17, dieta: "Silagem de milho" }],
        finalidade: "leite",
        pesagens: new Map(),
        detalhes: true,
        registros: [
            registro("leite", inicio, { valor: 19, observacao: "Medição do dia" }),
            registro("leite", fim, { valor: 17 }),
            registro("trato_animal", inicio, { planejado: 25, fornecido: 21 }),
            registro("trato_lote", inicio, { alvo_id: loteId, planejado: 180, fornecido: 175 }),
            registro("trato_lote", fim, { alvo_id: loteId, planejado: 180, fornecido: null })
        ]
    });
    assert.equal(resultado.linhas[0].indicador, 18);
    assert.equal(resultado.linhas[0].metaOrigem, "Animal");
    assert.equal(resultado.linhas[0].situacao, "Abaixo da meta");
    assert.equal(resultado.linhas[0].dieta, "Silagem de milho");
    assert.equal(resultado.linhas[0].medidas[0].observacao, "Medição do dia");
    assert.equal(resultado.linhas[0].trato.fornecido, 21);
    assert.equal(resultado.linhas[1].situacao, "Sem lançamentos");
    assert.equal(resultado.cobertura, 1);
    assert.deepEqual(resultado.tratoLote, {
        lancamentos: 2, planejado: 360, fornecido: 175, comparaveis: 1, diferenca: -5
    });
});

test("reprodutor distingue dia sem coberturas registradas de ausência de dados e soma o período", () => {
    const outroId = new ObjectId().toString();
    const resultado = montarRelatorio({
        animais: [animal(animalId, 4), animal(terceiroId, 2), animal(outroId)],
        lotes: [], finalidade: "reprodutor", pesagens: new Map(),
        registros: [
            registro("reprodutor", inicio, { valor: 2 }),
            registro("reprodutor", fim, { valor: 3 }),
            registro("reprodutor", fim, { alvo_id: terceiroId, valor: 0 })
        ]
    });
    assert.equal(resultado.indicador, 5);
    assert.equal(resultado.linhas[0].situacao, "Meta atingida");
    assert.equal(resultado.linhas[1].indicador, 0);
    assert.equal(resultado.linhas[1].situacao, "Abaixo da meta");
    assert.equal(resultado.linhas[2].situacao, "Sem lançamentos");
});

test("agrupa a situação das metas por finalidade usando as mesmas regras da tabela", () => {
    const semMeta = new ObjectId().toString();
    const leiteira = new ObjectId().toString();
    const reprodutor = new ObjectId().toString();
    const semFinalidade = new ObjectId().toString();
    const resumo = resumirMetas({
        animais: [
            { ...animal(), finalidade: "engorda" },
            { ...animal(terceiroId), finalidade: "engorda" },
            { ...animal(semMeta), loteId: null, finalidade: "engorda" },
            { ...animal(leiteira, 20), finalidade: "leite" },
            { ...animal(reprodutor, 2), finalidade: "reprodutor" },
            { ...animal(semFinalidade), finalidade: null }
        ],
        lotes: [{ id: loteId, meta: 0.75 }],
        pesagens: new Map([
            [animalId, [{ data: inicio, valor: 360 }, { data: fim, valor: 384 }]],
            [semMeta, [{ data: inicio, valor: 360 }, { data: fim, valor: 372 }]]
        ]),
        registros: [
            registro("leite", inicio, { alvo_id: leiteira, valor: 18 }),
            registro("reprodutor", inicio, { alvo_id: leiteira, valor: 50 }),
            registro("reprodutor", inicio, { alvo_id: reprodutor, valor: 2 })
        ]
    });

    assert.deepEqual(resumo, [
        { finalidade: "engorda", metaAtingida: 1, abaixoDaMeta: 0, semMeta: 1, dadosInsuficientes: 1 },
        { finalidade: "leite", metaAtingida: 0, abaixoDaMeta: 1, semMeta: 0, dadosInsuficientes: 0 },
        { finalidade: "reprodutor", metaAtingida: 1, abaixoDaMeta: 0, semMeta: 0, dadosInsuficientes: 0 }
    ]);
});

before(async () => {
    mock.method(sessaoDAO, "buscarAtiva", async () => ({ usuario_id: usuarioId }));
    mock.method(usuarioDAO, "existe", async id => id === usuarioId);
    mock.method(database, "executarTransacao", async operacao => operacao({}));
    servidor = require("../server").listen(0, "127.0.0.1");
    await once(servidor, "listening");
    url = "http://127.0.0.1:" + servidor.address().port + "/api/relatorios";
});

after(async () => {
    if (servidor?.listening) await new Promise(resolve => servidor.close(resolve));
    mock.restoreAll();
});

function put(caminho, dados) {
    return fetch(url + caminho, { method: "PUT", headers, body: JSON.stringify(dados) });
}

function consulta(filtros = {}) {
    return "?" + new URLSearchParams({ finalidade: "engorda", inicio, fim, ...filtros });
}

test("API exige sessão e valida tipo, período, data e unidade antes de consultar o banco", async () => {
    assert.equal((await fetch(url + "/opcoes")).status, 401);
    assert.equal((await fetch(url + "/metas")).status, 401);
    assert.equal((await fetch(url + "/metas?fuso=Planeta%2FDesconhecido", { headers })).status, 400);
    for (const invalido of [{ finalidade: "matriz" }, { fim: "2026-11-31" }, { inicio: "2025-11-01" },
        { lote: "invalido" }, { fuso: "Planeta/Desconhecido" }]) {
        assert.equal((await fetch(url + consulta(invalido), { headers })).status, 400);
    }
    assert.equal((await put("/registros", { tipo: "reprodutor", alvoId: animalId, data: inicio, valor: 1.5 })).status, 400);
    assert.equal((await put("/registros", { tipo: "trato_lote", alvoId: loteId, data: inicio })).status, 400);
    assert.equal((await put("/registros", { tipo: "leite", alvoId: { id: animalId }, data: inicio, valor: 18 })).status, 400);
});

test("API delimita consultas e lançamentos a animais e lotes da sessão", async t => {
    const boi = { _id: new ObjectId(animalId), tipo: "Recria", nome: "Boi 042", ID: "042" };
    t.mock.method(boiDAO, "listar", async usuario => {
        assert.equal(usuario, usuarioId);
        return [boi];
    });
    t.mock.method(boiDAO, "buscarPorId", async (id, usuario) => {
        assert.equal(usuario, usuarioId);
        return id === animalId ? boi : null;
    });
    const salvarPerfil = t.mock.method(boiDAO, "salvarPerfilRelatorio", async (id, usuario, tipo, perfil) => {
        assert.equal(id.toString(), animalId);
        assert.equal(usuario, usuarioId);
        assert.equal(tipo, "Recria");
        assert.equal(perfil.finalidade, "engorda");
        return { matchedCount: 1 };
    });
    t.mock.method(relatorioDAO, "listarLotes", async usuario => {
        assert.equal(usuario, usuarioId);
        return [{ _id: new ObjectId(loteId), finalidade: "engorda", nome: "Terminação", meta: null }];
    });
    t.mock.method(relatorioDAO, "reservarLote", async (id, usuario) => {
        assert.equal(usuario, usuarioId);
        return id.toString() === loteId ? { _id: id, finalidade: "engorda" } : null;
    });
    t.mock.method(relatorioDAO, "listarRegistros", async (usuario, animais, lotes) => {
        assert.equal(usuario, usuarioId);
        assert.deepEqual(animais, [animalId]);
        assert.deepEqual(lotes, [loteId]);
        return [];
    });
    t.mock.method(historicoDAO, "buscarPesagensDeAnimais", async (ids, usuario) => {
        assert.deepEqual(ids, [animalId]);
        assert.equal(usuario, usuarioId);
        return [];
    });
    const persistencia = t.mock.method(relatorioDAO, "salvarRegistro", async (usuario, dados) => {
        assert.equal(usuario, usuarioId);
        assert.equal(dados.alvo_id, loteId);
        assert.equal(dados.fornecido, 0);
        assert.equal(dados.usuario_id, undefined);
    });

    const resposta = await fetch(url + consulta(), { headers });
    assert.equal(resposta.status, 200);
    assert.equal((await resposta.json()).linhas[0].id, animalId);
    assert.equal((await fetch(url + consulta({ animal: terceiroId }), { headers })).status, 404);
    assert.equal((await fetch(url + consulta({ lote: terceiroId }), { headers })).status, 404);
    assert.equal((await put("/animais/" + terceiroId, { finalidade: "engorda" })).status, 404);
    assert.equal((await put("/animais/" + animalId, { finalidade: "leite", loteId })).status, 400);
    assert.equal((await put("/animais/" + animalId, { loteId, revisao: 0 })).status, 200);
    assert.equal(salvarPerfil.mock.callCount(), 1);
    for (const alvoId of [terceiroId, animalId]) {
        const status = alvoId === terceiroId ? 404 : 400;
        assert.equal((await put("/registros", { tipo: "leite", alvoId, data: inicio, valor: 15 })).status, status);
    }
    assert.equal((await put("/registros", {
        tipo: "trato_lote", alvoId: loteId, data: inicio, planejado: 50, fornecido: 0, usuario_id: terceiroId
    })).status, 200);
    assert.equal(persistencia.mock.callCount(), 1);
});
