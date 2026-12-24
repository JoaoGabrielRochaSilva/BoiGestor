const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { after, before, mock, test } = require("node:test");
const { MongoClient, ObjectId } = require("mongodb");
const database = require("../config/database");

const uri = process.env.MONGODB_URI_TESTE;
assert.match(uri || "", /^mongodb:\/\/(?:127\.0\.0\.1|\[::1\]):\d+(?:\/)?$/,
    "Informe MONGODB_URI_TESTE como mongodb://127.0.0.1:PORTA de um replica set local.");

const cliente = new MongoClient(uri, { directConnection: true, serverSelectionTimeoutMS: 5000 });
const banco = cliente.db(`boigestor_teste_${randomUUID().replaceAll("-", "")}`);
const senha = "senha-local-de-teste";
const data = "2025-01-15";
const ficha = { ID: "1", raca: "Nelore", tipo: "Engorda", peso: 350 };
let servidor;
let api;
let prepararBanco = false;
let primeiraConta;
let segundaConta;

before(async () => {
    await cliente.connect();
    const conexao = await cliente.db("admin").command({ hello: 1 });
    assert.ok(conexao.setName, "O MongoDB local deve estar rodando como replica set.");

    mock.method(database, "getDB", () => banco);
    mock.method(database, "executarTransacao", operacao =>
        cliente.withSession(session => session.withTransaction(operacao))
    );
    const usuarioDAO = require("../models/usuarioDAO");
    const sessaoDAO = require("../models/sessaoDAO");
    const vacinacaoDAO = require("../models/vacinacaoDAO");
    const relatorioDAO = require("../models/relatorioDAO");
    const matrizDAO = require("../models/matrizDAO");
    prepararBanco = true;
    await banco.collection("usuarios").insertMany([
        { username: "legado-sem-email" },
        { username: "outro-legado-sem-email" },
        { username: "legado-com-email", email: "Conta.Legada@EXAMPLE.TEST" },
        { username: "arthur", senha: "123" }
    ]);
    await Promise.all([
        usuarioDAO.prepararColecao(),
        sessaoDAO.prepararColecao(),
        vacinacaoDAO.prepararColecoes(),
        relatorioDAO.prepararColecoes(),
        matrizDAO.prepararColecao()
    ]);

    servidor = require("../server").listen(0, "127.0.0.1");
    await once(servidor, "listening");
    api = `http://127.0.0.1:${servidor.address().port}/api`;
    primeiraConta = await criarConta("primeira");
    segundaConta = await criarConta("segunda");
});

after(async () => {
    try {
        if (servidor) await new Promise(resolve => servidor.close(resolve));
        if (prepararBanco) await banco.dropDatabase();
    } finally {
        await cliente.close();
        mock.restoreAll();
    }
});

async function requisitar(metodo, rota, { conta, dados, status = 200 } = {}) {
    const headers = new Headers();
    if (conta) headers.set("Authorization", `Bearer ${conta.token}`);
    if (dados !== undefined) headers.set("Content-Type", "application/json");
    const resposta = await fetch(api + rota, { method: metodo, headers, body: JSON.stringify(dados) });
    const resultado = await resposta.json();
    assert.equal(resposta.status, status, `${metodo} ${rota}: ${JSON.stringify(resultado)}`);
    if (status >= 400) {
        assert.equal(resultado.success, false);
        assert.equal(typeof resultado.message, "string");
    }
    return resultado;
}

function dadosConta(username) {
    return { nome: username, email: `${username}@example.test`, username, senha };
}

async function criarConta(username) {
    await requisitar("POST", "/usuarios", { dados: dadosConta(username), status: 201 });
    return requisitar("POST", "/auth/login", { dados: { usuario: username, senha } });
}

test("apenas um cadastro é gravado quando três requisições iguais chegam juntas", async () => {
    const respostas = await Promise.all(Array.from({ length: 3 }, () => fetch(api + "/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dadosConta("cadastro-simultaneo"))
    })));
    assert.deepEqual(respostas.map(resposta => resposta.status).sort(), [201, 409, 409]);
    assert.equal(await banco.collection("usuarios").countDocuments({ username: "cadastro-simultaneo" }), 1);
    await Promise.all(respostas.map(async resposta => {
        const resultado = await resposta.json();
        assert.equal(resultado.success, resposta.status === 201);
        assert.equal(typeof resultado.message, "string");
    }));
});

test("rejeita o e-mail de uma conta existente e preserva a validação do usuário", async () => {
    const emailDuplicado = await requisitar("POST", "/usuarios", {
        dados: { ...dadosConta("novo-usuario"), email: "  conta.legada@example.test  " },
        status: 409
    });
    assert.deepEqual(emailDuplicado, { success: false, message: "Este e-mail já está cadastrado." });

    const usuarioDuplicado = await requisitar("POST", "/usuarios", {
        dados: { ...dadosConta("primeira"), email: "outro@example.test" },
        status: 409
    });
    assert.deepEqual(usuarioDuplicado, { success: false, message: "Este nome de usuário já está cadastrado." });
});

test("grava só uma conta quando usuários diferentes enviam o mesmo e-mail ao mesmo tempo", async () => {
    const cadastros = [
        { ...dadosConta("email-simultaneo-a"), email: "concorrente@example.test" },
        { ...dadosConta("email-simultaneo-b"), email: "  CONCORRENTE@Example.Test  " }
    ];
    const respostas = await Promise.all(cadastros.map(dados => fetch(api + "/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dados)
    })));

    assert.deepEqual(respostas.map(resposta => resposta.status).sort(), [201, 409]);
    const conflito = await respostas.find(resposta => resposta.status === 409).json();
    assert.deepEqual(conflito, { success: false, message: "Este e-mail já está cadastrado." });
    const cadastro = await respostas.find(resposta => resposta.status === 201).json();
    assert.equal(cadastro.usuario.email.toLowerCase(), "concorrente@example.test");
    assert.equal(await banco.collection("usuarios").countDocuments({
        username: { $in: cadastros.map(dados => dados.username) }
    }), 1);
});

test("isola rebanhos, histórico e vacinação em requisições diretas à API", async () => {
    const contas = [primeiraConta, segundaConta];
    const [primeiro, segundo] = await Promise.all(contas.map((conta, indice) =>
        cadastrarRebanho(conta, contas[1 - indice])
    ));

    for (const [proprio, alheio] of [[primeiro, segundo], [segundo, primeiro]]) {
        const { conta } = proprio;
        const consulta = `?usuario_id=${alheio.conta.usuario.id}`;
        const bois = await requisitar("GET", "/bois" + consulta, { conta });
        assert.deepEqual(bois.map(boi => boi.id), [proprio.boi.id]);
        assert.equal(bois[0].usuario_id, conta.usuario.id);

        const historico = await requisitar("GET", "/historico/" + proprio.boi.id, { conta });
        assert.equal(historico.length, 2);
        assert.equal(historico[0].tipo_registro, "cadastro");
        assert.equal(historico[0].boi_id, proprio.boi.id);
        assert.equal(historico[0].usuario_id, conta.usuario.id);
        assert.equal(bois[0].peso, historico[0].peso_pesagem);
        proprio.boi = bois[0];
        const vacinacao = await requisitar("GET", "/vacinacao" + consulta, { conta });
        assert.deepEqual(vacinacao.animais.map(boi => boi.id), [proprio.boi.id]);
        assert.deepEqual(vacinacao.vacinas.map(vacina => vacina._id), [proprio.vacina._id]);
        assert.deepEqual(vacinacao.lotes.map(lote => lote._id), [proprio.lote._id]);
        assert.equal(vacinacao.aplicacoes.length, 1);
        assert.equal(vacinacao.aplicacoes[0].boi_id, proprio.boi.id);
        proprio.vacinacao = vacinacao;
        proprio.historico = historico;
    }

    for (const [metodo, rota, dados] of [
        ["GET", "/historico/" + segundo.boi.id],
        ["POST", "/historico", { ...segundo.pesagem, boi_id: segundo.boi.id }],
        ["PUT", "/bois/" + segundo.boi.id, { ...ficha, nome: "Outro nome" }],
        ["DELETE", "/bois/" + segundo.boi.id],
        ["PATCH", "/vacinacao/vacinas/" + segundo.vacina._id, { nome: "Outra vacina" }],
        ["DELETE", "/vacinacao/vacinas/" + segundo.vacina._id],
        ["PATCH", "/vacinacao/lotes/" + segundo.lote._id, segundo.plano],
        ["DELETE", "/vacinacao/lotes/" + segundo.lote._id],
        ["PATCH", "/vacinacao/aplicacoes/" + segundo.vacinacao.aplicacoes[0]._id, { data_prevista: "2025-01-16" }],
        ["POST", "/vacinacao/lotes", { ...primeiro.plano, id: new ObjectId().toString(), animais_ids: [segundo.boi.id] }],
        ["POST", "/vacinacao/lotes", { ...primeiro.plano, id: new ObjectId().toString(), vacina_id: segundo.vacina._id }]
    ]) {
        await requisitar(metodo, rota, { conta: primeiraConta, dados, status: 404 });
    }

    for (const rota of ["/bois", "/historico/" + segundo.boi.id, "/vacinacao"]) {
        await requisitar("GET", rota, { status: 401 });
    }

    assert.deepEqual(await requisitar("GET", "/bois", { conta: segundaConta }), [segundo.boi]);
    assert.deepEqual(await requisitar("GET", "/historico/" + segundo.boi.id, { conta: segundaConta }), segundo.historico);
    assert.deepEqual(await requisitar("GET", "/vacinacao", { conta: segundaConta }), segundo.vacinacao);
    assert.deepEqual(await requisitar("GET", "/vacinacao", { conta: primeiraConta }), primeiro.vacinacao);

    await requisitar("PUT", "/bois/" + primeiro.boi.id, {
        conta: primeiraConta,
        dados: { ...ficha, nome: "Nome atualizado" }
    });
});

async function cadastrarRebanho(conta, outraConta) {
    const usuario_id = outraConta.usuario.id;
    const { boi } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, nome: conta.usuario.nome, usuario_id }, status: 201
    });
    const pesagem = { peso: 360, producao: "Normal", alimentacao: "Normal", data_alteracao: data, usuario_id };
    await requisitar("POST", "/historico", {
        conta, dados: { ...pesagem, boi_id: boi.id }, status: 201
    });
    const { vacina } = await requisitar("POST", "/vacinacao/vacinas", {
        conta, dados: { id: new ObjectId().toString(), nome: conta.usuario.nome, usuario_id }, status: 201
    });
    const plano = {
        id: new ObjectId().toString(), nome: conta.usuario.nome, vacina_id: vacina._id,
        animais_ids: [boi.id], quantidade_doses: 1, intervalo_dias: 0, data_primeira_dose: data, usuario_id
    };
    const { lote } = await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    return { conta, boi, vacina, lote, plano, pesagem };
}

test("recusa credenciais de demonstração e contas legadas sem senha", async () => {
    for (const dados of [
        { usuario: "arthur", senha: "123" },
        { usuario: "legado-sem-email", senha: "undefined" }
    ]) {
        const resposta = await requisitar("POST", "/auth/login", { dados, status: 401 });
        assert.equal(resposta.message, "Usuário ou senha inválidos.");
    }
});

test("isola os relatórios e mantém um único lançamento diário no MongoDB", async () => {
    const rota = "/relatorios";
    const conta = primeiraConta;
    const titulo = "Terminação de teste";
    const inicio = "2025-01-01";
    const fim = "2025-01-31";
    const { boi } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, ID: "relatorio-1", nome: "Engorda de teste" }, status: 201
    });
    const { boi: reprodutor } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, ID: "relatorio-2", nome: "Reprodutor de teste", tipo: "Reprodutor" }, status: 201
    });
    await requisitar("PUT", rota + "/lotes", { conta, dados: { finalidade: "engorda", nome: titulo, dieta: "Silagem", meta: 0.75 } });
    const { lotes } = await requisitar("GET", rota + "/opcoes", { conta });
    const lote = lotes.find(item => item.nome === titulo);
    await requisitar("PUT", rota + "/lotes", {
        conta: segundaConta, dados: { loteId: lote.id, finalidade: "engorda", nome: titulo, meta: 1 }, status: 404
    });
    await requisitar("PUT", rota + "/animais/" + boi.id, { conta, dados: { finalidade: "engorda", loteId: lote.id } });
    await requisitar("PUT", rota + "/animais/" + boi.id, {
        conta: segundaConta, dados: { finalidade: "engorda" }, status: 404
    });

    for (const [dia, peso] of [[inicio, 350], [fim, 374]]) {
        await requisitar("POST", "/historico", {
            conta, dados: { boi_id: boi.id, peso, producao: "Normal", alimentacao: "Normal", data_alteracao: dia }, status: 201
        });
    }

    const trato = { tipo: "trato_lote", alvoId: lote.id, data: inicio, planejado: 100, fornecido: 95 };
    await Promise.all(Array.from({ length: 3 }, () => requisitar("PUT", rota + "/registros", { conta, dados: trato })));
    await requisitar("PUT", rota + "/registros", { conta: segundaConta, dados: trato, status: 404 });
    await requisitar("PUT", rota + "/registros", { conta, dados: { ...trato, fornecido: 96 } });
    assert.equal(await banco.collection("relatorioRegistros").countDocuments({ alvo_id: lote.id }), 1);

    const consulta = rota + "?finalidade=engorda&inicio=" + inicio + "&fim=" + fim + "&lote=" + lote.id;
    const relatorio = await requisitar("GET", consulta, { conta });
    assert.equal(relatorio.linhas[0].id, boi.id);
    assert.equal(relatorio.linhas[0].indicador, 0.8);
    assert.equal(relatorio.linhas[0].situacao, "Meta atingida");
    assert.equal(relatorio.tratoLote.fornecido, 96);
    assert.equal(relatorio.tratoLoteRegistros[0].data, inicio);
    await requisitar("GET", consulta, { conta: segundaConta, status: 404 });

    await requisitar("PUT", rota + "/lotes", {
        conta, dados: { finalidade: "engorda", nome: "Outro lote de teste" }
    });
    const outrasOpcoes = await requisitar("GET", rota + "/opcoes", { conta });
    const outroLote = outrasOpcoes.lotes.find(item => item.nome === "Outro lote de teste");
    await requisitar("PUT", rota + "/registros", {
        conta, dados: { ...trato, alvoId: outroLote.id, data: fim }
    });
    await requisitar("PUT", rota + "/registros", {
        conta, dados: { ...trato, alvoId: outroLote.id, data: "2025-02-01" }
    });

    const periodo = rota + "?finalidade=engorda&inicio=" + inicio + "&fim=" + fim;
    const consolidado = await requisitar("GET", periodo, { conta });
    assert.deepEqual(consolidado.tratoLoteRegistros.map(({ loteId, data }) => [loteId, data]), [
        [lote.id, inicio], [outroLote.id, fim]
    ]);
    assert.equal(consolidado.tratoLote.lancamentos, 2);

    const individual = await requisitar("GET", periodo + "&lote=" + outroLote.id, { conta });
    assert.deepEqual(individual.tratoLoteRegistros.map(item => item.loteId), [outroLote.id]);
    const outraConta = await requisitar("GET", periodo, { conta: segundaConta });
    assert.deepEqual(outraConta.tratoLoteRegistros, []);

    const registroReprodutivo = { tipo: "reprodutor", alvoId: reprodutor.id, data: fim, valor: 3 };
    await requisitar("PUT", rota + "/registros", { conta, dados: registroReprodutivo });
    const cobertura = await requisitar("GET", rota + "?finalidade=reprodutor&inicio=" + inicio + "&fim=" + fim, { conta });
    assert.equal(cobertura.linhas.find(item => item.id === reprodutor.id).indicador, 3);

    const { boi: leiteira } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, ID: "relatorio-3", nome: "Leiteira de teste", tipo: "Leiteira" }, status: 201
    });
    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { finalidade: "reprodutor" }, status: 400 });
    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { loteId: lote.id }, status: 404 });
    await banco.collection("bois").updateOne({ _id: new ObjectId(leiteira.id) }, {
        $set: { relatorio: { finalidade: "reprodutor", lote_id: new ObjectId(lote.id), meta: 3 } }
    });
    const opcoesCorrigidas = await requisitar("GET", rota + "/opcoes", { conta });
    const perfilLeiteira = opcoesCorrigidas.animais.find(item => item.id === leiteira.id);
    assert.equal(perfilLeiteira.finalidade, "leite");
    assert.equal(perfilLeiteira.meta, null);
    assert.equal(perfilLeiteira.loteId, null);

    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { meta: 18 } });
    await requisitar("PUT", rota + "/registros", {
        conta, dados: { tipo: "leite", alvoId: leiteira.id, data: fim, valor: 20.5 }
    });
    const leite = await requisitar("GET", rota + "?finalidade=leite&inicio=" + inicio + "&fim=" + fim + "&animal=" + leiteira.id, { conta });
    assert.equal(leite.linhas[0].indicador, 20.5);
    assert.equal(leite.linhas[0].medidas[0].data, fim);
    assert.equal(leite.linhas[0].situacao, "Meta atingida");
});

test("salva o cadastro e o peso inicial juntos, inclusive quando o histórico falha", async t => {
    const conta = primeiraConta;
    const dados = { ...ficha, ID: "peso-inicial", nome: "Peso inicial", fuso: "America/Sao_Paulo" };
    const historicoDAO = require("../models/historicoDAO");
    const registrar = historicoDAO.registrar;
    let falhar = true;
    t.mock.method(console, "error", () => {});
    t.mock.method(historicoDAO, "registrar", (...args) => {
        if (falhar) throw new Error("Falha simulada ao escrever o histórico.");
        return registrar(...args);
    });

    await requisitar("POST", "/bois", { conta, dados, status: 500 });
    const filtro = { ID: dados.ID, usuario_id: conta.usuario.id };
    assert.equal(await banco.collection("bois").countDocuments(filtro), 0);

    falhar = false;
    const { boi } = await requisitar("POST", "/bois", { conta, dados, status: 201 });
    await requisitar("POST", "/bois", { conta, dados, status: 409 });
    const [pesagem, ...outros] = await requisitar("GET", "/historico/" + boi.id, { conta });
    assert.equal(outros.length, 0);
    assert.equal(pesagem.tipo_registro, "cadastro");
    assert.equal(pesagem.peso_pesagem, dados.peso);
    assert.equal(pesagem.data_alteracao, pesagem.data_registro + "T00:00:00.000Z");
});

test("corrige a última pesagem na data original e preserva o histórico", async () => {
    const conta = primeiraConta;
    const campos = { ...ficha, ID: "peso-corrigido", nome: "Correção de peso" };
    await requisitar("POST", "/bois", { conta, dados: { ...campos, tipo: "Outro" }, status: 400 });
    const { boi } = await requisitar("POST", "/bois", { conta, dados: campos, status: 201 });
    assert.equal(boi.producao, undefined);
    assert.equal(boi.alimentacao, undefined);
    const rotaBoi = "/bois/" + boi.id;
    const rotaHistorico = "/historico/" + boi.id;
    const [inicial] = await requisitar("GET", rotaHistorico, { conta });
    await requisitar("PUT", rotaBoi, { conta, dados: { ...campos, peso: 349, pesagemId: inicial.id, pesoAnterior: 350 } });
    const [inicialCorrigida, ...pesagensExtras] = await requisitar("GET", rotaHistorico, { conta });
    assert.equal(pesagensExtras.length, 0);
    assert.equal(inicialCorrigida.id, inicial.id);
    assert.equal(inicialCorrigida.peso_pesagem, 349);

    const inicio = inicial.data_registro;
    const fim = new Date(Date.parse(inicio) + 10 * 86_400_000).toISOString().slice(0, 10);
    const { historico: ultima } = await requisitar("POST", "/historico", {
        conta, dados: { boi_id: boi.id, peso: 375, data_alteracao: fim }, status: 201
    });
    await requisitar("POST", "/historico", {
        conta, dados: { boi_id: boi.id, peso: 350, data_alteracao: inicio }, status: 201
    });
    const atual = (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
    assert.equal(atual.peso, 375);

    const correcao = { ...campos, peso: 374, pesagemId: ultima.id, pesoAnterior: 375 };
    await requisitar("PUT", rotaBoi, { conta: segundaConta, dados: correcao, status: 404 });
    await requisitar("PUT", rotaBoi, { conta, dados: { ...correcao, pesagemId: null }, status: 409 });
    await requisitar("PUT", rotaBoi, { conta, dados: correcao });
    await requisitar("PUT", rotaBoi, { conta, dados: correcao });

    const historico = await requisitar("GET", rotaHistorico, { conta });
    assert.deepEqual(historico.map(registro => registro.peso_pesagem), [374, 350, 349]);
    assert.equal(historico[0].id, ultima.id);
    assert.equal(historico[0].data_registro, fim);
    assert.ok(historico[0].peso_corrigido_em);

    const semPeso = { nome: "Nome corrigido", ID: campos.ID, tipo: campos.tipo, raca: campos.raca };
    await requisitar("PUT", rotaBoi, { conta, dados: semPeso });
    const historicoEdicao = await requisitar("GET", rotaHistorico, { conta });
    const edicao = historicoEdicao.find(registro => registro.tipo_registro === "edicao");
    assert.ok(edicao);
    assert.equal(edicao.peso_pesagem, null);

    const filtros = new URLSearchParams({ finalidade: "engorda", inicio, fim, animal: boi.id });
    const relatorio = await requisitar("GET", "/relatorios?" + filtros, { conta });
    assert.equal(relatorio.linhas[0].indicador, 2.4);
    assert.equal(relatorio.linhas[0].registros, 2);
});

test("resume as metas dos últimos 30 dias da própria conta e mantém a situação da tabela", async () => {
    const rota = "/relatorios";
    const resumo = await requisitar("GET", rota + "/metas?fuso=America%2FSao_Paulo", { conta: primeiraConta });
    assert.equal((Date.parse(resumo.fim) - Date.parse(resumo.inicio)) / 86_400_000, 29);

    for (const grupo of resumo.grupos) {
        const filtros = new URLSearchParams({
            finalidade: grupo.finalidade, inicio: resumo.inicio, fim: resumo.fim, fuso: "America/Sao_Paulo"
        });
        const { linhas } = await requisitar("GET", rota + "?" + filtros, { conta: primeiraConta });
        assert.deepEqual(grupo, {
            finalidade: grupo.finalidade,
            metaAtingida: linhas.filter(linha => linha.situacao === "Meta atingida").length,
            abaixoDaMeta: linhas.filter(linha => linha.situacao === "Abaixo da meta").length,
            semMeta: linhas.filter(linha => linha.situacao === "Sem meta").length,
            dadosInsuficientes: linhas.filter(linha => linha.indicador === null).length
        });
        assert.ok(linhas.every(linha => typeof linha.raca === "string"));
    }

    const outraConta = await requisitar("GET", rota + "/metas", { conta: segundaConta });
    assert.deepEqual(outraConta.grupos, [
        { finalidade: "engorda", metaAtingida: 0, abaixoDaMeta: 0, semMeta: 0, dadosInsuficientes: 1 },
        { finalidade: "leite", metaAtingida: 0, abaixoDaMeta: 0, semMeta: 0, dadosInsuficientes: 0 },
        { finalidade: "reprodutor", metaAtingida: 0, abaixoDaMeta: 0, semMeta: 0, dadosInsuficientes: 0 }
    ]);
});

test("mantém uma única identificação por conta sob cadastros concorrentes", async () => {
    const ID = "781230";
    const fichaNova = { ...ficha, ID, nome: "Cadastro concorrente" };
    const conta = primeiraConta;
    const headers = { Authorization: `Bearer ${conta.token}`, "Content-Type": "application/json" };
    const respostas = await Promise.all(Array.from({ length: 3 }, () => fetch(api + "/bois", {
        method: "POST", headers, body: JSON.stringify(fichaNova)
    })));
    assert.deepEqual(respostas.map(resposta => resposta.status).sort(), [201, 409, 409]);

    const [animal] = await banco.collection("bois").find({ usuario_id: conta.usuario.id, ID }).toArray();
    assert.equal(await banco.collection("bois").countDocuments({ usuario_id: conta.usuario.id, ID }), 1);
    assert.equal(await banco.collection("historicoBois").countDocuments({ boi_id: animal._id.toString() }), 1);
    await requisitar("POST", "/bois", { conta: segundaConta, dados: fichaNova, status: 201 });

    await banco.collection("bois").updateOne({ _id: animal._id }, { $set: { ID: Number(ID) } });
    await requisitar("POST", "/bois", { conta, dados: fichaNova, status: 409 });
});

test("retira o animal excluído dos indicadores e conserva os registros do lote", async () => {
    const conta = primeiraConta;
    const outraConta = segundaConta;
    const rota = "/relatorios";
    const { boi } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, ID: "remocao-relatorio", nome: "Animal a remover", tipo: "Leiteira" }, status: 201
    });
    const lotePermitido = { finalidade: "leite", nome: "Lote da verificação de remoção", meta: 20 };
    await requisitar("PUT", rota + "/lotes", { conta, dados: lotePermitido });
    await requisitar("PUT", rota + "/lotes", { conta: outraConta, dados: lotePermitido });
    async function idLote(sessao) {
        const { lotes } = await requisitar("GET", rota + "/opcoes", { conta: sessao });
        return lotes.find(item => item.nome === lotePermitido.nome).id;
    }

    const lote = await idLote(conta);
    const loteDeOutraConta = await idLote(outraConta);
    await requisitar("PUT", rota + "/animais/" + boi.id, {
        conta, dados: { loteId: loteDeOutraConta }, status: 404
    });
    await requisitar("PUT", rota + "/animais/" + boi.id, { conta, dados: { loteId: lote } });

    const resumo = await requisitar("GET", rota + "/metas", { conta });
    const dia = resumo.fim;
    const medicao = { tipo: "leite", alvoId: boi.id, data: dia, valor: 23 };
    const trato = { tipo: "trato_lote", alvoId: lote, data: dia, planejado: 100, fornecido: 99 };
    for (const dados of [medicao, trato, { tipo: "trato_animal", alvoId: boi.id, data: dia, planejado: 12 }]) {
        await requisitar("PUT", rota + "/registros", { conta: outraConta, dados, status: 404 });
        await requisitar("PUT", rota + "/registros", { conta, dados });
    }

    const filtros = new URLSearchParams({ finalidade: "leite", inicio: resumo.inicio, fim: dia, lote });
    const consulta = rota + "?" + filtros;
    const detalhe = consulta + "&animal=" + boi.id;
    const antes = await requisitar("GET", detalhe, { conta });
    assert.equal(antes.linhas[0].indicador, 23);
    assert.equal(antes.linhas[0].situacao, "Meta atingida");
    assert.equal(antes.linhas[0].tratoIndividual.length, 1);
    const metasAntes = await requisitar("GET", rota + "/metas", { conta });
    await requisitar("GET", detalhe, { conta: outraConta, status: 404 });
    await requisitar("DELETE", "/bois/" + boi.id, { conta: outraConta, status: 404 });
    await requisitar("DELETE", "/bois/" + boi.id, { conta });

    await requisitar("GET", detalhe, { conta, status: 404 });
    await requisitar("GET", "/historico/" + boi.id, { conta, status: 404 });
    await requisitar("PUT", rota + "/registros", { conta, dados: medicao, status: 404 });
    const depois = await requisitar("GET", consulta, { conta });
    assert.deepEqual(depois.linhas, []);
    assert.deepEqual(depois.serie, []);
    assert.equal(depois.indicador, null);
    assert.equal(depois.tratoLote.fornecido, 99);
    assert.equal(depois.tratoLoteRegistros.length, 1);
    const metasDepois = await requisitar("GET", rota + "/metas", { conta });
    assert.equal(metasDepois.grupos.find(grupo => grupo.finalidade === "leite").metaAtingida,
        metasAntes.grupos.find(grupo => grupo.finalidade === "leite").metaAtingida - 1);
});

test("acompanha matrizes por data e lote com vínculos restritos à conta", async () => {
    const conta = primeiraConta;
    const outra = segundaConta;
    const rota = "/relatorios/matrizes";
    const hoje = new Date();
    const dia = diferenca => new Date(+hoje + diferenca * 86_400_000).toISOString().slice(0, 10);
    const cadastro = async (ID, tipo, dados = {}, sessao = conta) => (await requisitar("POST", "/bois", {
        conta: sessao, dados: { ...ficha, ID, tipo, nome: ID, ...dados }, status: 201
    })).boi.id;
    const matriz = await cadastro("Matriz de teste", "Matriz");
    const leiteira = await cadastro("Leiteira acompanhada", "Leiteira", { acompanhar_reproducao: true });
    const semAcompanhamento = await cadastro("Leiteira sem acompanhamento", "Leiteira");
    const touro = await cadastro("Touro da matriz", "Reprodutor");
    const touroDeOutraConta = await cadastro("Touro de outra conta", "Reprodutor", {}, outra);
    const opcoes = async sessao => requisitar("GET", rota + "/opcoes", { conta: sessao });
    assert.deepEqual(new Set((await opcoes(conta)).matrizes.map(item => item.id)), new Set([matriz, leiteira]));
    assert.deepEqual((await opcoes(outra)).matrizes, []);
    await requisitar("GET", rota + "/opcoes", { status: 401 });

    const dadosLote = { nome: "Lote reprodutivo" };
    for (const sessao of [conta, outra]) {
        await requisitar("POST", rota + "/lotes", { conta: sessao, dados: dadosLote, status: 201 });
    }
    const loteDuplicado = await requisitar("POST", rota + "/lotes", { conta, dados: dadosLote, status: 409 });
    assert.equal(loteDuplicado.campo, "nome");
    const [{ id: lote }] = (await opcoes(conta)).lotes;
    const [{ id: loteAlheio }] = (await opcoes(outra)).lotes;
    await requisitar("PUT", rota + "/" + matriz + "/lote", { conta, dados: { loteId: loteAlheio }, status: 404 });
    await requisitar("PUT", rota + "/" + matriz + "/lote", { conta, dados: { loteId: lote } });

    const historico = rota + "/" + matriz + "?ate=" + dia(0);
    const eventos = rota + "/" + matriz + "/eventos";
    const cobertura = { tipo: "cobertura", data: dia(-20), metodo: "cobertura", reprodutorId: touro };
    await requisitar("GET", historico, { conta: outra, status: 404 });
    await requisitar("POST", eventos, { conta: outra, dados: cobertura, status: 404 });
    await requisitar("POST", eventos, { conta, dados: { ...cobertura, reprodutorId: touroDeOutraConta }, status: 404 });
    await requisitar("POST", eventos, { conta, dados: { ...cobertura, reprodutorId: leiteira }, status: 404 });
    await requisitar("POST", rota + "/" + semAcompanhamento + "/eventos", { conta, dados: cobertura, status: 404 });

    const concorrentes = await Promise.all([201, 409].map(() => fetch(api + eventos, {
        method: "POST",
        headers: { Authorization: "Bearer " + conta.token, "Content-Type": "application/json" },
        body: JSON.stringify(cobertura)
    })));
    assert.deepEqual(concorrentes.map(resposta => resposta.status).sort(), [201, 409]);
    const duplicado = await concorrentes.find(resposta => resposta.status === 409).json();
    assert.equal(duplicado.campo, "data");

    const previsao = { tipo: "diagnostico", data: dia(-10), resultado: "confirmada", partoPrevisto: dia(15) };
    const previsaoInvalida = await requisitar("POST", eventos, {
        conta, dados: { ...previsao, partoPrevisto: dia(-11) }, status: 400
    });
    assert.equal(previsaoInvalida.campo, "partoPrevisto");
    const { evento } = await requisitar("POST", eventos, { conta, dados: previsao, status: 201 });
    await requisitar("PUT", eventos + "/" + evento.id, { conta: outra, dados: previsao, status: 404 });
    await requisitar("PUT", rota + "/" + leiteira + "/eventos/" + evento.id, { conta, dados: previsao, status: 404 });
    const cicloInvalido = await requisitar("POST", eventos, { conta, dados: { ...cobertura, data: dia(-2) }, status: 409 });
    assert.equal(cicloInvalido.campo, "data");

    const periodo = new URLSearchParams({ inicio: dia(-5), fim: dia(0), lote });
    const consulta = rota + "?" + periodo;
    const relatorio = await requisitar("GET", consulta, { conta });
    assert.deepEqual(relatorio.totais, { cobertura: 0, diagnostico: 0, parto: 0 });
    assert.deepEqual(relatorio.linhas.map(linha => linha.id), [matriz]);
    assert.equal(relatorio.linhas[0].situacao, "prenhezConfirmada");
    assert.equal(relatorio.partosPrevistos[0].partoPrevisto, dia(15));
    assert.deepEqual(Object.keys(relatorio.linhas[0].ultimoEvento).sort(), ["data", "metodo", "tipo"]);
    assert.deepEqual(Object.keys(relatorio.partosPrevistos[0]).sort(), ["id", "identificacao", "nome", "partoPrevisto"]);
    assert.deepEqual(relatorio.agenda, { inicio: dia(1), fim: dia(30) });
    await requisitar("GET", consulta, { conta: outra, status: 404 });

    await requisitar("PUT", eventos + "/" + evento.id, {
        conta, dados: { ...previsao, partoPrevisto: dia(30) }
    });
    assert.equal((await requisitar("GET", consulta, { conta })).partosPrevistos[0].partoPrevisto, dia(30));
    const corteAnterior = await requisitar("GET", rota + "/" + matriz + "?ate=" + dia(-15), { conta });
    assert.equal(corteAnterior.situacao, "aguardandoDiagnostico");
    assert.deepEqual(corteAnterior.eventos.map(item => item.tipo), ["cobertura"]);

    const reprodutor = "/relatorios?" + new URLSearchParams({
        finalidade: "reprodutor", inicio: dia(-25), fim: dia(0), animal: touro
    });
    assert.equal((await requisitar("GET", reprodutor, { conta })).linhas[0].indicador, 1);
    await requisitar("PUT", "/relatorios/registros", {
        conta, dados: { tipo: "reprodutor", alvoId: touro, data: cobertura.data, valor: 3 }
    });
    assert.equal((await requisitar("GET", reprodutor, { conta })).linhas[0].indicador, 3);

    const leite = "/relatorios?" + new URLSearchParams({
        finalidade: "leite", inicio: dia(-5), fim: dia(0), animal: leiteira
    });
    assert.equal((await requisitar("GET", leite, { conta })).linhas[0].id, leiteira);

    await requisitar("POST", eventos, { conta, dados: { tipo: "parto", data: dia(0), crias: 1 }, status: 201 });
    const aposParto = await requisitar("GET", consulta, { conta });
    assert.equal(aposParto.linhas[0].situacao, "partoRegistrado");
    assert.equal(aposParto.totais.parto, 1);
    assert.deepEqual(aposParto.partosPrevistos, []);

    await requisitar("DELETE", "/bois/" + matriz, { conta });
    await requisitar("GET", historico, { conta, status: 404 });
    const aposExclusao = await requisitar("GET", consulta, { conta });
    assert.deepEqual(aposExclusao.linhas, []);
    assert.deepEqual(aposExclusao.totais, { cobertura: 0, diagnostico: 0, parto: 0 });
});

test("protege todas as rotas de matrizes e usa a conta da sessão para gravar e consultar", async () => {
    const conta = primeiraConta;
    const outra = segundaConta;
    const rota = "/relatorios/matrizes";
    const hoje = new Date().toISOString().slice(0, 10);
    const periodo = "?inicio=" + hoje + "&fim=" + hoje;
    const matriz = async (sessao, nome) => (await requisitar("POST", "/bois", {
        conta: sessao, dados: { ...ficha, ID: nome, nome, tipo: "Matriz" }, status: 201
    })).boi.id;
    const propria = await matriz(conta, "Matriz da primeira conta");
    const alheia = await matriz(outra, "Matriz da segunda conta");
    const nome = "Lote de isolamento das matrizes";
    const parto = { tipo: "parto", data: hoje, crias: 1, observacao: "Observação restrita à ficha." };

    for (const [metodo, caminho, dados] of [
        ["GET", rota + "/opcoes"],
        ["GET", rota + periodo],
        ["GET", rota + "/" + propria + "?ate=" + hoje],
        ["POST", rota + "/lotes", { nome }],
        ["PUT", rota + "/" + propria + "/lote", { loteId: null }],
        ["POST", rota + "/" + propria + "/eventos", parto],
        ["PUT", rota + "/" + propria + "/eventos/" + new ObjectId(), parto]
    ]) {
        await requisitar(metodo, caminho, { dados, status: 401 });
    }

    const lotes = rota + "/lotes";
    await requisitar("POST", lotes, { conta, dados: { nome, usuario_id: outra.usuario.id }, status: 201 });
    const opcoes = await requisitar("GET", rota + "/opcoes", { conta });
    const { id: lote } = opcoes.lotes.find(item => item.nome === nome);
    const opcoesAlheias = await requisitar("GET", rota + "/opcoes", { conta: outra });
    assert.ok(!opcoesAlheias.lotes.some(item => item.id === lote));

    const vinculoAlheio = await requisitar("PUT", rota + "/" + alheia + "/lote", {
        conta, dados: { loteId: lote }, status: 404
    });
    const vinculoInexistente = await requisitar("PUT", rota + "/" + new ObjectId() + "/lote", {
        conta, dados: { loteId: lote }, status: 404
    });
    assert.deepEqual(vinculoAlheio, vinculoInexistente);
    await requisitar("PUT", rota + "/" + propria + "/lote", { conta, dados: { loteId: [lote] }, status: 400 });
    await requisitar("PUT", rota + "/" + propria + "/lote", { conta, dados: { loteId: lote } });
    await requisitar("GET", rota + periodo + "&fim=" + hoje, { conta, status: 400 });

    const eventos = rota + "/" + propria + "/eventos";
    const documento = await requisitar("POST", eventos, {
        conta, dados: { ...parto, usuario_id: outra.usuario.id, matriz_id: alheia }, status: 201
    });
    await requisitar("PUT", eventos + "/" + documento.evento.id, { conta: outra, dados: parto, status: 404 });
    const busca = "/?ate=" + hoje;
    const fichaPropria = await requisitar("GET", rota + "/" + propria + busca, { conta });
    assert.equal(fichaPropria.eventos[0].observacao, parto.observacao);
    assert.equal(fichaPropria.eventos[0].usuario_id, undefined);
    assert.deepEqual((await requisitar("GET", rota + "/" + alheia + busca, { conta: outra })).eventos, []);
    const consulta = await fetch(api + rota + periodo + "&lote=" + lote, {
        headers: { Authorization: "Bearer " + conta.token }
    });
    assert.equal(consulta.status, 200);
    assert.equal(consulta.headers.get("cache-control"), "no-store");
    assert.deepEqual((await consulta.json()).linhas.map(item => item.id), [propria]);
});

test("confirma a senha atual para alterar a conta e invalida as sessões anteriores", async () => {
    const conta = primeiraConta;
    const rota = "/usuarios/" + conta.usuario.id;
    const outraSessao = await requisitar("POST", "/auth/login", {
        dados: { usuario: conta.usuario.username, senha }
    });
    const senhaNova = "senha-nova-de-teste";

    await requisitar("PUT", rota, { conta, dados: { senha: senhaNova }, status: 403 });
    await requisitar("DELETE", rota, { conta, dados: { senha_atual: "senha-incorreta" }, status: 403 });
    await requisitar("PUT", rota, { conta, dados: { senha: "curta", senha_atual: senha }, status: 400 });
    await requisitar("PUT", rota, { conta, dados: { senha: senhaNova, senha_atual: senha } });

    for (const sessao of [conta, outraSessao]) {
        await requisitar("GET", rota, { conta: sessao, status: 401 });
    }
    await requisitar("POST", "/auth/login", { dados: { usuario: conta.usuario.username, senha }, status: 401 });
    const sessaoNova = await requisitar("POST", "/auth/login", {
        dados: { usuario: conta.usuario.username, senha: senhaNova }
    });
    await requisitar("GET", rota, { conta: sessaoNova });
});
