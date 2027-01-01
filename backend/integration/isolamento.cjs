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
const ficha = { ID: "1", raca: "Não informada", tipo: "Engorda", peso: 350 };
let servidor;
let api;
let prepararBanco = false;
let primeiraConta;
let segundaConta;

before(async () => {
    await cliente.connect();
    const conexao = await cliente.db("admin").command({ hello: 1 });
    assert.ok(conexao.setName, "O MongoDB local deve estar rodando como replica set.");

    // Substitua o acesso ao banco antes de importar os DAOs que capturam essas funções.
    mock.method(database, "getDB", () => banco);
    mock.method(database, "executarTransacao", operacao =>
        cliente.withSession(session => session.withTransaction(operacao))
    );
    const usuarioDAO = require("../models/usuarioDAO");
    const sessaoDAO = require("../models/sessaoDAO");
    const vacinacaoDAO = require("../models/vacinacaoDAO");
    const relatorioDAO = require("../models/relatorioDAO");
    const matrizDAO = require("../models/matrizDAO");
    const geneticaDAO = require("../models/geneticaDAO");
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
        require("../models/exclusaoArquivadoDAO").prepararColecao(),
        geneticaDAO.prepararColecao(),
        require("../models/lactacaoDAO").prepararColecao(),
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
        dados: { ...ficha, nome: "Nome atualizado", peso: primeiro.boi.peso }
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
        conta: segundaConta, dados: { revisao: 0, loteId: lote.id, finalidade: "engorda", nome: titulo, meta: 1 }, status: 404
    });
    await requisitar("PUT", rota + "/animais/" + boi.id, { conta, dados: { revisao: 0, finalidade: "engorda", loteId: lote.id } });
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
        conta, dados: { ...ficha, ID: "relatorio-3", nome: "Leiteira de teste", tipo: "Leiteira",
            lactacao: { situacao: "lactacao", inicio: "2025-01-01" } }, status: 201
    });
    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { finalidade: "reprodutor" }, status: 400 });
    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { revisao: 0, loteId: lote.id }, status: 404 });
    await banco.collection("bois").updateOne({ _id: new ObjectId(leiteira.id) }, {
        $set: { relatorio: { finalidade: "reprodutor", lote_id: new ObjectId(lote.id), meta: 3 } }
    });
    const opcoesCorrigidas = await requisitar("GET", rota + "/opcoes", { conta });
    const perfilLeiteira = opcoesCorrigidas.animais.find(item => item.id === leiteira.id);
    assert.equal(perfilLeiteira.finalidade, "leite");
    assert.equal(perfilLeiteira.meta, null);
    assert.equal(perfilLeiteira.loteId, null);

    await requisitar("PUT", rota + "/animais/" + leiteira.id, { conta, dados: { revisao: 0, meta: 18 } });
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
    await requisitar("PUT", rotaBoi, {
        conta, dados: { ...campos, peso: 349, pesagemId: inicial.id, pesoAnterior: 350, revisaoPesagem: 0 }
    });
    const [inicialCorrigida, ...pesagensExtras] = await requisitar("GET", rotaHistorico, { conta });
    assert.equal(pesagensExtras.length, 0);
    assert.equal(inicialCorrigida.id, inicial.id);
    assert.equal(inicialCorrigida.peso_pesagem, 349);

    const fim = inicial.data_registro;
    const inicio = new Date(Date.parse(fim) - 10 * 86_400_000).toISOString().slice(0, 10);
    await requisitar("PUT", rotaHistorico + "/" + inicial.id, {
        conta, dados: { peso: 349, revisao: inicialCorrigida.revisao, data: inicio }
    });
    const { historico: ultima } = await requisitar("POST", "/historico", {
        conta, dados: { boi_id: boi.id, peso: 375, data_alteracao: fim }, status: 201
    });
    await requisitar("POST", "/historico", {
        conta, dados: { boi_id: boi.id, peso: 350, data_alteracao: inicio }, status: 201
    });
    const atual = (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
    assert.equal(atual.peso, 375);

    const correcao = { ...campos, peso: 374, pesagemId: ultima.id, pesoAnterior: 375, revisaoPesagem: 0 };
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
        conta, dados: { ...ficha, ID: "remocao-relatorio", nome: "Animal a remover", tipo: "Leiteira",
            lactacao: { situacao: "lactacao", inicio: "2025-01-01" } }, status: 201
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
        conta, dados: { revisao: 0, loteId: loteDeOutraConta }, status: 404
    });
    await requisitar("PUT", rota + "/animais/" + boi.id, { conta, dados: { revisao: 0, loteId: lote } });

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
    await requisitar("DELETE", "/bois/" + boi.id, { conta, dados: { revisaoGenetica: 0 } });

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
    await requisitar("PUT", rota + "/" + matriz + "/lote", { conta, dados: { revisao: 0, loteId: loteAlheio }, status: 404 });
    await requisitar("PUT", rota + "/" + matriz + "/lote", { conta, dados: { revisao: 0, loteId: lote } });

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
        conta, dados: { revisao: 0, ...previsao, partoPrevisto: dia(30) }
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
    const manual = (await requisitar("GET", reprodutor, { conta })).linhas[0];
    assert.equal(manual.indicador, 3);
    const [lancamento] = manual.medidas;
    await requisitar("DELETE", "/relatorios/registros/" + lancamento.id, { conta, dados: { revisao: lancamento.revisao } });
    const automatico = (await requisitar("GET", reprodutor, { conta })).linhas[0];
    assert.equal(automatico.indicador, 1);
    assert.equal(automatico.medidas[0].id, undefined);

    const leite = "/relatorios?" + new URLSearchParams({
        finalidade: "leite", inicio: dia(-5), fim: dia(0), animal: leiteira
    });
    assert.equal((await requisitar("GET", leite, { conta })).linhas[0].id, leiteira);

    await requisitar("POST", eventos, { conta, dados: { tipo: "parto", data: dia(0), crias: 1 }, status: 201 });
    const aposParto = await requisitar("GET", consulta, { conta });
    assert.equal(aposParto.linhas[0].situacao, "partoRegistrado");
    assert.equal(aposParto.totais.parto, 1);
    assert.deepEqual(aposParto.partosPrevistos, []);

    await requisitar("DELETE", "/bois/" + matriz, { conta, dados: { revisaoGenetica: 0 } });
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
    await requisitar("PUT", rota + "/" + propria + "/lote", { conta, dados: { revisao: 0, loteId: lote } });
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

test("simula sem gravar, isola os pedigrees e exige confirmação na cobertura entre parentes", async () => {
    const conta = primeiraConta;
    const outra = segundaConta;
    const pai = [{ raca: "Nelore", percentual: 100 }];
    const mae = [{ raca: "Angus", percentual: 100 }];
    const calculadora = "/bois/calculadora";
    await requisitar("POST", calculadora, { dados: { pai, mae }, status: 401 });
    await requisitar("POST", calculadora, { conta, dados: { pai: pai.concat(mae), mae }, status: 400 });
    const esperado = await requisitar("POST", calculadora, { conta, dados: { pai, mae } });
    assert.equal(esperado.desconhecido, 0);
    assert.deepEqual(esperado.racas.map(item => item.percentual), [50, 50]);

    const { boi: touro } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "90201", nome: "Touro", tipo: "Reprodutor", composicao: pai } });
    const { boi: filha } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "90202", nome: "Filha", tipo: "Matriz", paiId: touro.id,
            maeId: { nome: "Externa", composicao: mae } } });
    const rebanho = await requisitar("GET", "/bois", { conta });
    const vacinacao = await requisitar("GET", "/vacinacao", { conta });
    for (const animais of [rebanho, vacinacao.animais]) {
        const cria = animais.find(item => item.id === filha.id);
        assert.equal(cria.raca, "Não informada");
        assert.equal(cria.racaEstimada, "Nelore × Angus");
        assert.equal(animais.find(item => item.id === touro.id).racaEstimada, undefined);
    }
    const consulta = "/bois/genealogia/" + filha.id + "/composicao";
    const simulacao = "/bois/cruzamento?paiId=" + touro.id + "&maeId=" + filha.id;
    for (const rota of [consulta, simulacao]) {
        await requisitar("GET", rota, { status: 401 });
        await requisitar("GET", rota, { conta: outra, status: 404 });
    }
    assert.deepEqual(await requisitar("GET", consulta, { conta }), { ...esperado, informada: false, coeficiente: null, incompleto: true });
    const dados = await requisitar("GET", simulacao, { conta });
    assert.equal(dados.permiteCobertura, true);
    assert.equal(dados.parentesco.relacao, "Pai e filha");
    assert.equal(dados.parentesco.coeficiente, 0.25);
    assert.deepEqual(dados.composicao.racas.map(item => item.percentual), [75, 25]);
    const rota = "/relatorios/matrizes/" + filha.id + "/eventos";
    const evento = { tipo: "cobertura", metodo: "cobertura", data, reprodutorId: touro.id };
    for (const confirmarParentesco of [false, "true"]) {
        const erro = await requisitar("POST", rota, { conta, dados: { ...evento, confirmarParentesco }, status: 409 });
        assert.equal(erro.campo, "confirmarParentesco");
    }
    await requisitar("POST", rota, { conta, dados: { ...evento, confirmarParentesco: true }, status: 201 });
    await requisitar("DELETE", "/bois/" + touro.id, { conta, dados: { revisaoGenetica: 0 } });
    assert.deepEqual(await requisitar("GET", consulta, { conta }), { ...esperado, informada: false, coeficiente: null, incompleto: true });
});

test("desempenho dos descendentes restringe pesagens, partos e composição à conta da sessão", async () => {
    const conta = primeiraConta;
    const rota = "/bois/genealogia/desempenho";
    await requisitar("GET", rota, { status: 401 });
    for (const consulta of ["?ano=9999", "?ano=abc", "?fuso=invalido", "?ano=2024&ano=2025"]) {
        await requisitar("GET", rota + consulta, { conta, status: 400 });
    }
    const { boi: matriz } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "94701", tipo: "Matriz", nome: "Lua" } });
    const { boi: cria } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "94702", nome: "Estrela", maeId: matriz.id, nascimento: data,
            paiId: { nome: "Externo", composicao: [{ raca: "Angus", percentual: 100 }] } } });
    await requisitar("POST", "/relatorios/matrizes/" + matriz.id + "/eventos", { conta, status: 201,
        dados: { tipo: "parto", data, crias: 1 } });
    await requisitar("POST", "/historico", { conta, status: 201,
        dados: { boi_id: cria.id, peso: 32, data_alteracao: data } });
    const outra = segundaConta;
    const alheio = await requisitar("GET", rota + "?usuario_id=" + conta.usuario.id, { conta: outra });
    assert.ok(!alheio.matrizes.some(item => item.id === matriz.id));
    const consulta = rota + "?ano=2025";
    for (const remover of [false, true]) {
        if (remover) await requisitar("DELETE", "/bois/" + cria.id, { conta, dados: { revisaoGenetica: 0 } });
        const relatorio = await requisitar("GET", consulta, { conta });
        const linha = relatorio.matrizes.find(item => item.id === matriz.id);
        const detalhe = await requisitar("GET", "/relatorios/matrizes/" + matriz.id + "?ate=" + data, { conta });
        assert.equal(detalhe.eventos[0].criasVinculadas, 1);
        assert.equal(linha.partos, 1);
        assert.deepEqual(linha.pesoInicial, { valor: 32, amostra: 1 });
        assert.equal(linha.crias[0].origem, remover ? "arquivado" : "rebanho");
        assert.ok(relatorio.reprodutores.some(item => item.id === cria.paiId));
    }
});

test("a edição genética é parcial e não altera o manejo nem as pesagens", async () => {
    const conta = primeiraConta;
    const { boi } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "96121", nome: "Dália", tipo: "Leiteira", acompanhar_reproducao: true } });
    const rota = "/bois/" + boi.id + "/genealogia";
    const dados = { revisaoGenetica: 0, nascimento: "2021-04-01", sexo: "Fêmea", paiId: { nome: "Touro" } };
    await requisitar("PATCH", rota, { dados, status: 401 });
    await requisitar("PATCH", rota, { conta: segundaConta, dados, status: 404 });
    for (const extra of [{ peso: 1 }, { nome: "Outro" }, { ID: "346" }, { tipo: "Engorda" },
        { acompanhar_reproducao: false }, { usuario_id: segundaConta.usuario.id }]) {
        await requisitar("PATCH", rota, { conta, dados: { ...dados, ...extra }, status: 400 });
    }
    await requisitar("PATCH", rota, { conta, dados: { revisaoGenetica: 0, sexo: "Macho" }, status: 400 });
    await requisitar("PATCH", rota, { conta, dados });
    const composicao = [{ raca: "Gir", percentual: 50 }, { raca: "Holandês", percentual: 50 }];
    await requisitar("PATCH", rota, { conta, dados: { revisaoGenetica: 1, composicao } });
    const obter = async () => (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
    const atual = await obter();
    assert.equal(atual.raca, "Gir × Holandês");
    assert.deepEqual(atual.composicao, composicao);
    assert.equal(atual.nascimento, dados.nascimento);
    assert.ok(atual.paiId);
    for (const campo of ["nome", "ID", "tipo", "peso", "acompanhar_reproducao"]) {
        assert.equal(atual[campo], boi[campo]);
    }
    await requisitar("PATCH", rota, { conta, dados: { revisaoGenetica: atual.revisaoGenetica, raca: "Angus" }, status: 400 });
    await requisitar("PATCH", rota, { conta, dados: { revisaoGenetica: atual.revisaoGenetica, raca: "Não informada", composicao: null, paiId: null } });
    assert.equal((await obter()).composicao, null);
    const historico = await requisitar("GET", "/historico/" + boi.id, { conta });
    assert.deepEqual(historico.filter(item => item.peso_pesagem !== null).map(item => item.peso_pesagem), [boi.peso]);
});

test("registra desmama, procedência e classificações, com histórico de saída", async () => {
    const conta = primeiraConta;
    const dados = { ...ficha, ID: "96801", nome: "Sol", nascimento: data, precisaoNascimento: "estimado",
        procedencia: "adquirido", desmama: { data: "2025-06-15", peso: 180 }, maeId: { nome: "Lua" }, filiacaoMae: "confirmada" };
    for (const invalido of [{ procedencia: "outra" }, { filiacaoPai: "confirmada" }, { filiacaoMae: "talvez" },
        { desmama: { data, peso: 0 } }, { desmama: { data: "2024-01-01", peso: 5 } },
        { desmama: { data: "9999-01-01", peso: 5 } }, { nascimento: null }]) {
        await requisitar("POST", "/bois", { conta, dados: { ...dados, ...invalido }, status: 400 });
    }
    const { boi } = await requisitar("POST", "/bois", { conta, dados, status: 201 });
    const rota = "/bois/" + boi.id;
    for (const alteracao of [{ nascimento: "2025-07-15" }, { procedencia: "nascido" }, { desmama: null }]) {
        await requisitar("PATCH", rota + "/genealogia", { conta, dados: { ...alteracao, revisaoGenetica: 0 }, status: 400 });
    }
    await requisitar("PATCH", rota + "/genealogia", { conta, dados: { revisaoGenetica: 0, maeId: { nome: "Outra" } } });
    await requisitar("DELETE", rota, { conta, dados: { motivoSaida: "erro" }, status: 400 });
    await requisitar("DELETE", rota, { conta, dados: { revisaoGenetica: 1, motivoSaida: "venda" } });
    const arquivo = (await requisitar("GET", "/bois/genealogia", { conta })).find(item => item.id === boi.id);
    assert.equal(arquivo.filiacaoMae, "informada");
    assert.equal(arquivo.motivoSaida, "venda");
    assert.equal(arquivo.procedencia, "adquirido");
    assert.equal(arquivo.precisaoNascimento, "estimado");
    const relatorio = await requisitar("GET", "/bois/genealogia/desempenho", { conta });
    const linha = relatorio.matrizes.find(item => item.id === arquivo.maeId);
    assert.deepEqual(linha.pesoDesmama, { valor: 180, amostra: 1 });
    assert.deepEqual(linha.crias[0].desmama, dados.desmama);
});

test("a inseminação aceita doador externo, verifica parentesco e usa a árvore na prévia", async () => {
    const conta = primeiraConta;
    const { boi } = await requisitar("POST", "/bois", { conta, status: 201,
        dados: { ...ficha, ID: "96802", tipo: "Matriz", nome: "Flor" } });
    const rota = "/relatorios/matrizes/" + boi.id + "/eventos";
    const base = { tipo: "cobertura", metodo: "inseminacao", data };
    const doadorExterno = { nome: "Sol", central: "Central" };
    const { evento } = await requisitar("POST", rota, { conta, status: 201, dados: { ...base, doadorExterno } });
    const paiId = evento.reprodutorId;
    const externos = "/bois/genealogia";
    const familiar = async id => (await requisitar("GET", externos, { conta })).find(item => item.id === id);
    assert.equal((await familiar(paiId)).central, "Central");
    for (const campos of [{ origem: "arquivado" }, { usuario_id: segundaConta.usuario.id }, { peso: 200 },
        { nascimento: data }, { sexo: "Fêmea" }]) {
        await requisitar("PUT", externos + "/" + paiId, { conta, dados: { revisaoGenetica: 0, nome: "Outro", ...campos }, status: 400 });
    }
    await requisitar("PATCH", "/bois/" + boi.id + "/genealogia", { conta, dados: { revisaoGenetica: 0, nascimento: data }, status: 400 });
    await requisitar("PUT", externos + "/" + paiId, { conta, dados: { revisaoGenetica: 0, nascimento: "2019-03-01" } });
    await requisitar("POST", rota, { conta, dados: { ...base, data: "2018-05-01", reprodutorId: paiId }, status: 400 });
    const ancestral = { composicao: [{ raca: "Gir", percentual: 100 }] };
    await requisitar("PUT", externos + "/" + paiId, { conta, dados: { revisaoGenetica: 1, paiId: ancestral } });
    assert.equal((await familiar(paiId)).central, "Central");
    assert.equal((await familiar(paiId)).nome, "Sol");
    const avo = (await familiar(paiId)).paiId;
    await requisitar("PUT", externos + "/" + avo, { conta, status: 400, dados: { revisaoGenetica: 0, nome: "Ciclo", paiId } });
    const previa = { paiId, maeId: boi.id, pai: null, mae: null };
    await requisitar("POST", "/bois/calculadora", { conta: segundaConta, dados: previa, status: 404 });
    const estimativa = await requisitar("POST", "/bois/calculadora", { conta, dados: previa });
    assert.deepEqual(estimativa, { racas: [{ raca: "Gir", percentual: 25 }], desconhecido: 75 });
    await requisitar("PATCH", "/bois/" + boi.id + "/genealogia", { conta, dados: { revisaoGenetica: 0, paiId, filiacaoPai: "presumida" } });
    const dados = { ...base, reprodutorId: paiId, data: "2025-02-10" };
    await requisitar("POST", rota, { conta, dados: { ...dados, metodo: "cobertura" }, status: 404 });
    await requisitar("POST", rota, { conta, dados, status: 409 });
    await requisitar("POST", rota, { conta, dados: { ...dados, confirmarParentesco: true }, status: 201 });
    const opcoes = await requisitar("GET", "/relatorios/matrizes/opcoes", { conta: segundaConta });
    assert.ok(!opcoes.doadoresExternos.some(item => item.id === paiId));
});

test("o catálogo protege a seleção de raças e permite manter identificações antigas", async () => {
    const conta = primeiraConta;
    await requisitar("GET", "/bois/racas", { status: 401 });
    const { racas, naoInformada } = await requisitar("GET", "/bois/racas", { conta });
    assert.ok(racas.includes("Nelore") && racas.includes("Angus"));
    assert.equal(racas.length, new Set(racas).size);
    const base = { ...ficha, nome: "Safira", ID: "97121", raca: "Nelore" };
    const invalida = [{ raca: "Fora da lista", percentual: 20 }];
    for (const extra of [{}, { composicao: invalida }, { composicao: [{ raca: "Nelore", percentual: 0 }] },
        { raca: naoInformada, paiId: { raca: "Nelore" } }]) {
        await requisitar("POST", "/bois", { conta, dados: { ...base, ...extra }, status: 400 });
    }
    const composicao = [{ raca: "Nelore", percentual: 62.5 }, { raca: "Angus", percentual: 37.5 }];
    const { boi } = await requisitar("POST", "/bois", { conta, status: 201, dados: { ...base, composicao } });
    assert.equal(boi.raca, "Nelore × Angus");
    const rota = "/bois/" + boi.id;
    await requisitar("PATCH", rota + "/genealogia", { conta, dados: { revisaoGenetica: 0, sexo: "Fêmea" } });
    await requisitar("PATCH", rota + "/genealogia", { conta, dados: { composicao: invalida }, status: 400 });
    await requisitar("POST", "/bois/calculadora", { conta, dados: { pai: invalida, mae: null }, status: 400 });
    await banco.collection("bois").updateOne({ _id: new ObjectId(boi.id) },
        { $set: { raca: "Identificação antiga", composicao: null } });
    const atual = (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
    const legado = { ...base, nome: "Safira II", raca: "Identificação antiga", revisaoGenetica: atual.revisaoGenetica };
    const atualizado = await requisitar("PUT", rota, { conta, dados: legado });
    assert.equal(atualizado.boi.raca, legado.raca);
    assert.equal(atualizado.boi.composicao, null);
    await requisitar("PUT", rota, { conta, dados: { ...legado, revisaoGenetica: atualizado.boi.revisaoGenetica, raca: "Outra" }, status: 400 });
});

test("preserva a estimativa da matriz no relatório e na genealogia após a saída", async () => {
    const conta = primeiraConta;
    const cadastrar = async (ID, tipo, dados) => (await requisitar("POST", "/bois", {
        conta, status: 201, dados: { ...ficha, ID, nome: ID, tipo, ...dados }
    })).boi;
    const pai = await cadastrar("QA-Pai", "Reprodutor", { composicao: [{ raca: "Angus", percentual: 100 }] });
    const mae = await cadastrar("QA-Mãe", "Matriz", { composicao: [{ raca: "Nelore", percentual: 100 }] });
    const filha = await cadastrar("QA-Filha", "Matriz", { paiId: pai.id, maeId: mae.id });
    const arquivar = animal => requisitar("DELETE", "/bois/" + animal.id, { conta, dados: { revisaoGenetica: 0, motivoSaida: "outra" } });
    const conferir = animal => {
        assert.equal(animal.raca, "Não informada");
        assert.equal(animal.racaEstimada, "Angus × Nelore");
    };
    await arquivar(mae);
    const rota = "/relatorios/matrizes";
    const relatorio = await requisitar("GET", rota + "?inicio=" + data + "&fim=" + data, { conta });
    conferir(relatorio.linhas.find(item => item.id === filha.id));
    conferir((await requisitar("GET", rota + "/" + filha.id + "?ate=" + data, { conta })).animal);
    await arquivar(filha);
    const arquivo = async () => (await requisitar("GET", "/bois/genealogia", { conta })).find(item => item.id === filha.id);
    conferir(await arquivo());
    await arquivar(pai);
    conferir(await arquivo());
    const outraConta = await requisitar("GET", "/bois/genealogia", { conta: segundaConta });
    assert.ok(!outraConta.some(item => item.id === filha.id));
});

test("desempenho inclui a estimativa racial mesmo com um ancestral arquivado e isola as contas", async () => {
    const conta = primeiraConta;
    const cadastrar = async (ID, dados) => (await requisitar("POST", "/bois", {
        conta, status: 201, dados: { ...ficha, ID, nome: ID, ...dados }
    })).boi;
    const pai = await cadastrar("Pai desempenho", { tipo: "Reprodutor", composicao: [{ raca: "Angus", percentual: 100 }] });
    const mae = await cadastrar("Mãe desempenho", { tipo: "Matriz", composicao: [{ raca: "Nelore", percentual: 100 }] });
    const cria = await cadastrar("Cria desempenho", { paiId: pai.id, maeId: mae.id });
    await requisitar("DELETE", "/bois/" + pai.id, { conta, dados: { revisaoGenetica: 0, motivoSaida: "outra" } });
    const rota = "/relatorios?finalidade=engorda&inicio=" + data + "&fim=" + data;
    const { linhas } = await requisitar("GET", rota, { conta });
    const animal = linhas.find(item => item.id === cria.id);
    assert.equal(animal.raca, "Não informada");
    assert.equal(animal.racaEstimada, "Angus × Nelore");
    const outra = await requisitar("GET", rota, { conta: segundaConta });
    assert.ok(!outra.linhas.some(item => item.id === cria.id));
});

async function cadastrarParaCorrecao(ID, campos = {}, conta = primeiraConta) {
    const { boi } = await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, nome: "Teste " + ID, ID, ...campos }, status: 201
    });
    return boi.id;
}

test("corrigir data e excluir pesagens recalcula a ficha e preserva a única medição", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("pesagem-1");
    const rota = "/historico/" + id;
    const historico = () => requisitar("GET", rota, { conta });
    const peso = async () => (await requisitar("GET", "/bois", { conta })).find(item => item.id === id).peso;
    const [inicial] = await historico();
    const dados = { revisao: 0 };
    await requisitar("DELETE", rota + "/" + inicial.id, { conta, dados, status: 409 });
    assert.equal((await historico()).length, 1);
    const { historico: medida } = await requisitar("POST", "/historico", {
        conta, status: 201, dados: { boi_id: id, peso: 380, data_alteracao: data }
    });
    await requisitar("PUT", rota + "/" + inicial.id, { conta, dados: { ...dados, peso: 360, data: "2024-12-01" } });
    assert.equal(await peso(), 380);
    const caminho = rota + "/" + medida.id;
    await requisitar("PUT", caminho, { conta: segundaConta, dados: { ...dados, peso: 444 }, status: 404 });
    await requisitar("DELETE", caminho, { conta: segundaConta, dados, status: 404 });
    await requisitar("PUT", caminho, { conta, dados: { ...dados, peso: 0 }, status: 400 });
    await requisitar("PUT", caminho, { conta, dados: { ...dados, peso: 390 } });
    assert.equal(await peso(), 390);
    await requisitar("DELETE", caminho, { conta, dados, status: 409 });
    await requisitar("DELETE", caminho, { conta, dados: { revisao: 1 } });
    assert.equal(await peso(), 360);
    assert.equal((await historico())[0].data_registro, "2024-12-01");
});

test("mover ou excluir a pesagem antiga preserva a alimentação no dia original", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("misto-1");
    const rota = "/historico/" + id;
    const { historico } = await requisitar("POST", "/historico", {
        conta, status: 201, dados: { boi_id: id, peso: 300, alimentacao: "Pasto", data_alteracao: data }
    });
    const novoDia = "2025-01-17";
    await requisitar("PUT", rota + "/" + historico.id, { conta, dados: { peso: 301, data: novoDia, revisao: 0 } });
    const registros = await requisitar("GET", rota, { conta });
    const original = registros.find(item => item.id === historico.id);
    assert.equal(original.data_registro, data);
    assert.equal(original.alimentacao, "Pasto");
    assert.equal(original.peso_pesagem, null);
    const medicao = registros.find(item => item.data_registro === novoDia);
    assert.equal(medicao.peso_pesagem, 301);
    await requisitar("DELETE", rota + "/" + medicao.id, { conta, dados: { revisao: 0 } });
    const atual = await requisitar("GET", rota, { conta });
    assert.equal(atual.find(item => item.id === original.id).alimentacao, "Pasto");
    assert.equal(atual.filter(item => item.peso_pesagem !== null).length, 1);
});

test("integra lactação, prenhez, secagem e produção sem exigir a ficha da cria", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("lactacao-1", {
        tipo: "Leiteira", acompanhar_reproducao: true, lactacao: { situacao: "novilha" }
    });
    const eventos = "/relatorios/matrizes/" + id + "/eventos";
    const rota = "/relatorios/animais/" + id + "/lactacao";
    const detalhe = async fim => (await requisitar("GET",
        "/relatorios?finalidade=leite&animal=" + id + "&inicio=2025-01-01&fim=" + fim, { conta })).linhas[0];
    const registrar = (data, status = 200) => requisitar("PUT", "/relatorios/registros", {
        conta, dados: { tipo: "leite", alvoId: id, data, valor: 15.5 }, status
    });
    await registrar("2025-01-01", 409);
    const inicio = "2025-01-02";
    const { evento } = await requisitar("POST", eventos, { conta, dados: { tipo: "parto", data: inicio }, status: 201 });
    await registrar("2025-01-01", 409);
    await registrar(inicio);
    await registrar("2025-09-01");
    await requisitar("POST", eventos, { conta, status: 201, dados: {
        tipo: "diagnostico", resultado: "confirmada", data: "2025-05-01", partoPrevisto: "2025-12-31"
    } });
    const linha = await detalhe("2025-11-01");
    assert.equal(linha.reproducao, "prenhezConfirmada");
    assert.equal(linha.lactacao.situacao, "lactacao");
    assert.equal(linha.lactacao.previsao, "2025-11-01");
    assert.equal(linha.lactacao.ciclos[0].litros, 31);
    const dados = { revisao: linha.lactacao.revisao, inicio, partoId: evento.id, secagem: "2025-11-01" };
    await requisitar("PUT", rota, { dados, status: 401 });
    await requisitar("PUT", rota, { conta: segundaConta, dados, status: 404 });
    await requisitar("PUT", rota, { conta, dados: { ...dados, secagem: "2025-09-01" }, status: 409 });
    await requisitar("PUT", rota, { conta, dados });
    await requisitar("PUT", rota, { conta, dados, status: 409 });
    await registrar(dados.secagem, 409);
    await requisitar("DELETE", eventos + "/" + evento.id, { conta, dados: { revisao: 0 }, status: 409 });
    const matriz = await requisitar("GET", "/relatorios/matrizes/" + id + "?ate=2025-11-01", { conta });
    assert.equal(matriz.animal.lactacao.situacao, "seca");
    assert.equal((await detalhe("2025-10-31")).lactacao.ciclos[0].secagem, null);
    await requisitar("POST", eventos, { conta, dados: { tipo: "parto", data: "2025-12-31" }, status: 201 });
    await registrar("2025-12-31");
    const atual = await detalhe("2025-12-31");
    assert.deepEqual(atual.lactacao.ciclos.map(c => c.litros), [31, 15.5]);
    assert.equal(atual.lactacao.dias, 1);
});

test("detalhar em Matrizes o parto da aquisição preserva a secagem e um único ciclo", async () => {
    const conta = primeiraConta;
    const lactacao = { situacao: "seca", inicio: "2024-01-01", secagem: "2024-10-01" };
    const id = await cadastrarParaCorrecao("lactacao-3", { tipo: "Leiteira", acompanhar_reproducao: true, lactacao });
    await requisitar("PUT", "/relatorios/registros", { conta, dados: {
        tipo: "leite", alvoId: id, data: "2024-08-01", valor: 12
    } });
    const { evento } = await requisitar("POST", "/relatorios/matrizes/" + id + "/eventos", {
        conta, dados: { tipo: "parto", data: lactacao.inicio }, status: 201
    });
    const { linhas } = await requisitar("GET",
        "/relatorios?finalidade=leite&inicio=2024-10-01&fim=2024-11-30&animal=" + id, { conta });
    const { ciclos, situacao } = linhas[0].lactacao;
    assert.equal(situacao, "seca");
    assert.equal(ciclos.length, 1);
    assert.equal(ciclos[0].partoId, evento.id);
    assert.equal(ciclos[0].litros, 12);
    assert.equal(ciclos[0].secagem, lactacao.secagem);
    assert.equal(linhas[0].indicador, null);
});

test("valida a lactação adquirida e serializa a secagem concorrente com o leite", async () => {
    const conta = primeiraConta;
    const lactacao = { situacao: "lactacao", inicio: "2025-01-01" };
    const id = await cadastrarParaCorrecao("lactacao-2", { tipo: "Leiteira", lactacao });
    const rota = "/relatorios/animais/" + id + "/lactacao";
    const alterar = (inicial, status) => requisitar("PUT", rota, { conta, dados: { inicial, revisao: 1 }, status });
    await alterar({ ...lactacao, inicio: "2025-02-30" }, 400);
    const inicial = { ...lactacao, situacao: "seca", secagem: "2025-10-01" };
    const resultados = await Promise.all([
        [rota, { inicial, revisao: 1 }],
        ["/relatorios/registros", { tipo: "leite", alvoId: id, data: inicial.secagem, valor: 18 }]
    ].map(async ([rota, dados]) => {
        const resposta = await fetch(api + rota, { method: "PUT", body: JSON.stringify(dados),
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + conta.token } });
        await resposta.json();
        return resposta.status;
    }));
    assert.deepEqual(resultados.sort(), [200, 409]);
});

test("pesagens respeitam nascimento e dia atual na inclusão, correção e edição da ficha", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("qa-peso", { nascimento: "2023-01-01" });
    const incluir = (dia, status) => requisitar("POST", "/historico", {
        conta, status, dados: { boi_id: id, peso: 890, data_alteracao: dia }
    });
    for (const dia of ["2099-01-01", "2022-12-31", "2099-01-01T12:00:00Z", Date.UTC(2022, 11, 31)]) {
        await incluir(dia, 400);
    }
    const rota = "/historico/" + id;
    assert.equal((await requisitar("GET", rota, { conta })).length, 1);
    const { historico } = await incluir("2024-03-15", 201);
    for (const dia of ["2099-01-01", "2022-12-31"]) {
        await requisitar("PUT", rota + "/" + historico.id, {
            conta, dados: { peso: 900, data: dia, revisao: 0 }, status: 400
        });
    }
    await requisitar("PATCH", "/bois/" + id + "/genealogia", {
        conta, dados: { revisaoGenetica: 0, nascimento: "2024-03-16" }, status: 400
    });
    const animal = (await requisitar("GET", "/bois", { conta })).find(a => a.id === id);
    assert.equal(animal.nascimento, "2023-01-01");
    assert.equal(animal.peso, 350);
});

test("protege o ciclo do leite ao trocar tipo, mover, excluir ou corrigir o parto", async () => {
    const conta = primeiraConta;
    const campos = { ID: "qa-ciclos", nome: "Ciclos", raca: ficha.raca, tipo: "Leiteira", acompanhar_reproducao: true };
    const id = await cadastrarParaCorrecao(campos.ID, campos);
    const destino = await cadastrarParaCorrecao("qa-destino", { tipo: "Matriz" });
    const eventos = "/relatorios/matrizes/" + id + "/eventos";
    const parto = async data => (await requisitar("POST", eventos, { conta, dados: { tipo: "parto", data }, status: 201 })).evento;
    const primeiro = await parto("2024-02-01");
    const segundo = await parto("2025-02-01");
    await requisitar("PUT", "/relatorios/registros", {
        conta, dados: { tipo: "leite", alvoId: id, valor: 24, data: "2025-02-10" }
    });
    let revisaoGenetica = 0;
    const alterar = async (tipo, status) => {
        const { boi } = await requisitar("PUT", "/bois/" + id, {
            conta, dados: { ...campos, tipo, revisaoGenetica, acompanhar_reproducao: tipo === "Leiteira" }, status
        });
        if (boi) revisaoGenetica = boi.revisaoGenetica;
    };
    await alterar("Reprodutor", 409);
    await alterar("Engorda", 200);
    await requisitar("PATCH", "/bois/" + id + "/genealogia", { conta, dados: { revisaoGenetica, sexo: "Macho" }, status: 409 });
    await alterar("Matriz", 200);
    const caminho = eventos + "/" + segundo.id;
    await requisitar("DELETE", caminho, { conta, dados: { revisao: 0 }, status: 409 });
    for (const mudanca of [{ data: "2025-02-11" }, { matrizId: destino }, { tipo: "diagnostico", resultado: "negativa" }]) {
        await requisitar("PUT", caminho, { conta, dados: { tipo: "parto", data: segundo.data, revisao: 0, ...mudanca }, status: 409 });
    }
    await requisitar("PUT", caminho, { conta, dados: { tipo: "parto", data: "2025-02-02", revisao: 0 } });
    await alterar("Leiteira", 200);
    const { linhas } = await requisitar("GET",
        "/relatorios?finalidade=leite&inicio=2025-01-01&fim=2025-12-31&animal=" + id, { conta });
    assert.deepEqual(linhas[0].lactacao.ciclos.map(c => [c.partoId, c.litros]), [[primeiro.id, null], [segundo.id, 24]]);
    assert.equal((await requisitar("GET", "/relatorios/matrizes/" + destino + "?ate=2025-12-31", { conta })).eventos.length, 0);
});

test("ficha sem ciclo não aceita leite e o histórico legado pode ser conciliado", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("qa-legado", { tipo: "Leiteira", nascimento: "2020-01-01", acompanhar_reproducao: true });
    const rota = "/relatorios/animais/" + id + "/lactacao";
    const dados = { tipo: "leite", alvoId: id, valor: 17, data };
    const medir = (dia, status) => requisitar("PUT", "/relatorios/registros", { conta, dados: { ...dados, data: dia }, status });
    await medir("2019-12-31", 400);
    await medir(data, 409);
    await banco.collection("relatorioRegistros").insertOne({
        usuario_id: conta.usuario.id, tipo: "leite", alvo_id: id, valor: 17, data, revisao: 1
    });
    const consultar = async () => (await requisitar("GET",
        "/relatorios?finalidade=leite&inicio=2025-01-01&fim=2025-12-31&animal=" + id, { conta })).linhas[0];
    assert.deepEqual((await consultar()).lactacao.semCiclo, { quantidade: 1, litros: 17 });
    await requisitar("POST", "/relatorios/matrizes/" + id + "/eventos", {
        conta, dados: { tipo: "parto", data: "2025-05-01" }, status: 409
    });
    await requisitar("PUT", rota, { conta, dados: { revisao: 0, inicial: { situacao: "lactacao", inicio: "2024-11-01" } } });
    await medir("2099-01-01", 400);
    await medir("2025-02-01", 200);
    const atual = await consultar();
    assert.equal(atual.lactacao.semCiclo.quantidade, 0);
    assert.equal(atual.lactacao.ciclos[0].litros, 34);
    const { evento } = await requisitar("POST", "/relatorios/matrizes/" + id + "/eventos", {
        conta, status: 201, dados: { tipo: "parto", data: "2024-11-01" }
    });
    await requisitar("PUT", "/bois/" + id, {
        conta, dados: { ...ficha, ID: "qa-legado", nome: "Legado", tipo: "Matriz" }
    });
    await requisitar("DELETE", "/relatorios/matrizes/" + id + "/eventos/" + evento.id, {
        conta, dados: { revisao: 0 }, status: 409
    });
});

test("novilha, filiação e intervalos de parto são coerentes nos dois sentidos", async () => {
    const conta = primeiraConta;
    const leiteira = { tipo: "Leiteira", acompanhar_reproducao: true, nascimento: "2022-01-01" };
    const novilha = { situacao: "novilha" };
    const maeId = await cadastrarParaCorrecao("qa-novilha", { ...leiteira, lactacao: novilha });
    const rota = "/relatorios/matrizes/" + maeId + "/eventos";
    const lactacao = id => "/relatorios/animais/" + id + "/lactacao";
    await requisitar("PUT", lactacao(maeId), { conta, dados: { revisao: 1, inicial: null }, status: 409 });
    const cria = { ...ficha, ID: "qa-cria", nome: "Cria", nascimento: data, maeId, filiacaoMae: "confirmada" };
    await requisitar("POST", "/bois", { conta, dados: cria, status: 409 });
    await requisitar("POST", "/bois", { conta, dados: { ...cria, nascimento: null }, status: 409 });
    const parto = (data, status) => requisitar("POST", rota, { conta, dados: { tipo: "parto", data }, status });
    await parto("2022-01-02", 409);
    await parto(data, 201);
    await parto("2025-01-16", 409);
    await requisitar("POST", "/bois", { conta, dados: cria, status: 201 });
    const outra = await cadastrarParaCorrecao("qa-outra", leiteira);
    await requisitar("POST", "/bois", { conta, dados: { ...cria, ID: "qa-filha", maeId: outra }, status: 201 });
    await requisitar("PUT", lactacao(outra), { conta, dados: { revisao: 0, inicial: novilha }, status: 409 });
    const seca = await cadastrarParaCorrecao("qa-seca", { ...leiteira,
        lactacao: { situacao: "seca", inicio: "2024-02-01", secagem: "2024-10-01" } });
    await requisitar("PUT", lactacao(seca), { conta, dados: { revisao: 1, inicial: null }, status: 409 });
    await requisitar("PUT", "/relatorios/registros", { conta, dados: { tipo: "leite", alvoId: seca, data, valor: 18 }, status: 409 });
});

test("a inclusão concorrente de leite preserva o vencedor e a saída impede correção, transferência e exclusão", async () => {
    const conta = primeiraConta;
    const leiteira = { tipo: "Leiteira", lactacao: { situacao: "lactacao", inicio: "2024-12-01" } };
    const alvoId = await cadastrarParaCorrecao("qa-concorrente", leiteira);
    const destino = await cadastrarParaCorrecao("qa-ativa", leiteira);
    const dados = { tipo: "leite", data, alvoId };
    const rota = "/relatorios/registros";
    const valores = [20, 35];
    const respostas = await Promise.all(valores.map(valor => fetch(api + rota, {
        method: "PUT", headers: { Authorization: "Bearer " + conta.token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...dados, valor })
    })));
    const status = respostas.map(r => r.status);
    await Promise.all(respostas.map(r => r.json()));
    assert.deepEqual([...status].sort(), [200, 409]);
    const filtro = { alvo_id: alvoId, usuario_id: conta.usuario.id, tipo: "leite", data };
    const registros = banco.collection("relatorioRegistros");
    const registro = await registros.findOne(filtro);
    assert.equal(registro.valor, valores[status.indexOf(200)]);
    const url = rota + "/" + registro._id;
    await requisitar("DELETE", "/bois/" + alvoId, { conta, dados: { revisaoGenetica: 0, motivoSaida: "venda" } });
    const edicao = { ...dados, valor: 40, revisao: registro.revisao };
    await requisitar("PUT", url, { conta, dados: edicao, status: 409 });
    await requisitar("PUT", url, { conta, dados: { ...edicao, alvoId: destino }, status: 409 });
    await requisitar("DELETE", url, { conta, dados: { revisao: registro.revisao }, status: 409 });
    assert.deepEqual(await registros.findOne(filtro), registro);
});

test("edição por lançamento preserva o destino ocupado, rejeita revisões antigas e isola contas", async () => {
    const conta = primeiraConta;
    const leiteira = { tipo: "Leiteira", lactacao: { situacao: "lactacao", inicio: "2025-01-01" } };
    const alvoId = await cadastrarParaCorrecao("leite-1", leiteira);
    const outro = await cadastrarParaCorrecao("leite-2", leiteira);
    const rota = "/relatorios/registros";
    const dados = { tipo: "leite", alvoId, data, valor: 12 };
    const medidas = async id => (await requisitar("GET",
        "/relatorios?finalidade=leite&inicio=2025-01-01&fim=2025-01-31&animal=" + id, { conta })).linhas[0].medidas;
    await requisitar("PUT", rota, { conta, dados });
    await requisitar("PUT", rota, { conta, dados: { ...dados, alvoId: outro, valor: 9 } });
    const [registro] = await medidas(alvoId);
    const caminho = rota + "/" + registro.id;
    const correcao = { ...dados, revisao: registro.revisao, alvoId: outro, valor: 13 };
    await requisitar("PUT", caminho, { conta, dados: correcao, status: 409 });
    assert.equal((await medidas(alvoId))[0].valor, 12);
    assert.equal((await medidas(outro))[0].valor, 9);
    await requisitar("DELETE", caminho, { conta: segundaConta, dados: correcao, status: 404 });
    await requisitar("PUT", caminho, { conta: segundaConta, dados: correcao, status: 404 });
    await requisitar("PUT", caminho, { conta, dados: { ...correcao, data: "2025-01-10" } });
    assert.deepEqual(await medidas(alvoId), []);
    const [alterado] = await medidas(outro);
    assert.equal(alterado.valor, 13);
    assert.equal(alterado.id, registro.id);
    await requisitar("DELETE", caminho, { conta, dados: correcao, status: 409 });
    await requisitar("DELETE", caminho, { conta, dados: { revisao: alterado.revisao } });
    assert.equal((await medidas(outro)).length, 1);
});

test("lotes não podem ser removidos com vínculos ou histórico de trato", async () => {
    const conta = primeiraConta;
    const rota = "/relatorios/lotes";
    const dados = { finalidade: "engorda", nome: "Lote para correção" };
    await requisitar("PUT", rota, { conta, dados });
    const { lotes } = await requisitar("GET", "/relatorios/opcoes", { conta });
    const { id: loteId } = lotes.find(item => item.nome === dados.nome);
    const id = await cadastrarParaCorrecao("lote-correcao");
    const excluir = (status, contaTeste = conta) => requisitar("DELETE", rota + "/" + loteId,
        { conta: contaTeste, dados: { revisao: 1 }, status });
    await requisitar("PUT", rota, { conta, dados: { ...dados, loteId, revisao: 0, nome: "Lote corrigido" } });
    await excluir(404, segundaConta);
    await requisitar("PUT", rota, { conta, dados: { ...dados, loteId, revisao: 0 }, status: 409 });
    await requisitar("PUT", "/relatorios/animais/" + id, { conta, dados: { revisao: 0, loteId } });
    await excluir(409);
    await requisitar("PUT", "/relatorios/animais/" + id, { conta, dados: { revisao: 1, loteId: null } });
    await requisitar("PUT", "/relatorios/registros", { conta, dados: { tipo: "trato_lote", alvoId: loteId, data, planejado: 40 } });
    await excluir(409);
    const resultado = await requisitar("GET", "/relatorios?finalidade=engorda&inicio=" + data + "&fim=" + data + "&lote=" + loteId, { conta });
    const [registro] = resultado.tratoLoteRegistros;
    await requisitar("DELETE", "/relatorios/registros/" + registro.id, { conta, dados: { revisao: registro.revisao } });
    await excluir(200);
    await excluir(404);
});

test("uma vinculação concorrente nunca aponta para um lote excluído", async () => {
    const conta = primeiraConta;
    const nome = "Lote concorrente";
    await requisitar("PUT", "/relatorios/lotes", { conta, dados: { finalidade: "engorda", nome } });
    const opcoes = () => requisitar("GET", "/relatorios/opcoes", { conta });
    const { id, revisao } = (await opcoes()).lotes.find(item => item.nome === nome);
    const animal = await cadastrarParaCorrecao("lote-concorrente");
    const headers = { Authorization: "Bearer " + conta.token, "Content-Type": "application/json" };
    const [vinculo, exclusao] = await Promise.all([
        fetch(api + "/relatorios/animais/" + animal, { method: "PUT", headers, body: JSON.stringify({ loteId: id, revisao: 0 }) }),
        fetch(api + "/relatorios/lotes/" + id, { method: "DELETE", headers, body: JSON.stringify({ revisao }) })
    ]);
    const { animais, lotes } = await opcoes();
    assert.equal(lotes.some(item => item.id === id), vinculo.ok);
    assert.equal(animais.find(item => item.id === animal).loteId === id, vinculo.ok);
    assert.deepEqual([vinculo.status, exclusao.status], vinculo.ok ? [200, 409] : [404, 200]);
});

test("transferir evento valida as duas matrizes e desfazer uma transferência não duplica registros", async () => {
    const conta = primeiraConta;
    const matriz = await cadastrarParaCorrecao("mae-a", { tipo: "Matriz" });
    const destino = await cadastrarParaCorrecao("mae-b", { tipo: "Matriz" });
    const alheia = await cadastrarParaCorrecao("mae-c", { tipo: "Matriz" }, segundaConta);
    const rota = id => "/relatorios/matrizes/" + id + "/eventos";
    const listar = async id => (await requisitar("GET", "/relatorios/matrizes/" + id + "?ate=" + data, { conta })).eventos;
    const dados = { tipo: "diagnostico", resultado: "negativa", data };
    const { evento } = await requisitar("POST", rota(matriz), { conta, dados, status: 201 });
    const origem = rota(matriz) + "/" + evento.id;
    await requisitar("PUT", origem, { conta, dados: { ...dados, revisao: evento.revisao, matrizId: alheia }, status: 404 });
    await requisitar("DELETE", origem, { conta: segundaConta, dados: evento, status: 404 });
    await requisitar("PUT", origem, { conta, dados: { ...dados, matrizId: destino, revisao: evento.revisao } });
    assert.deepEqual(await listar(matriz), []);
    const [transferido] = await listar(destino);
    assert.equal(transferido.id, evento.id);
    const alvo = rota(destino) + "/" + evento.id;
    await requisitar("DELETE", alvo, { conta, dados: evento, status: 409 });
    await requisitar("PUT", alvo, { conta, dados: { ...dados, matrizId: matriz, revisao: transferido.revisao } });
    assert.deepEqual(await listar(destino), []);
    const [atual] = await listar(matriz);
    await requisitar("DELETE", origem, { conta, dados: atual });
    assert.deepEqual(await listar(matriz), []);
});

test("excluir ou transferir um diagnóstico não pode invalidar o ciclo original", async () => {
    const conta = primeiraConta;
    const matriz = await cadastrarParaCorrecao("ciclo-a", { tipo: "Matriz" });
    const destino = await cadastrarParaCorrecao("ciclo-b", { tipo: "Matriz" });
    const rota = "/relatorios/matrizes/" + matriz + "/eventos";
    const salvar = dados => requisitar("POST", rota, { conta, dados, status: 201 });
    await salvar({ tipo: "diagnostico", resultado: "confirmada", data: "2024-10-01" });
    const dados = { tipo: "diagnostico", resultado: "negativa", data: "2024-11-01", revisao: 0 };
    const { evento } = await salvar(dados);
    await salvar({ tipo: "cobertura", metodo: "cobertura", data });
    await requisitar("DELETE", rota + "/" + evento.id, { conta, dados, status: 409 });
    await requisitar("PUT", rota + "/" + evento.id, { conta, dados: { ...dados, matrizId: destino }, status: 409 });
});

test("o parto protege a filiação e limita o cadastro concorrente, incluindo crias arquivadas", async () => {
    const conta = primeiraConta;
    const maeId = await cadastrarParaCorrecao("parto-a", { tipo: "Matriz" });
    const destino = await cadastrarParaCorrecao("parto-b", { tipo: "Matriz" });
    const paiId = await cadastrarParaCorrecao("pai-a", { tipo: "Reprodutor" });
    const outro = await cadastrarParaCorrecao("pai-b", { tipo: "Reprodutor" });
    const rota = "/relatorios/matrizes/" + maeId + "/eventos";
    const cobertura = { tipo: "cobertura", metodo: "cobertura", reprodutorId: paiId, data: "2024-04-01" };
    const { evento: servico } = await requisitar("POST", rota, { conta, dados: cobertura, status: 201 });
    const dados = { tipo: "parto", data, crias: 1, revisao: 0 };
    const { evento } = await requisitar("POST", rota, { conta, dados, status: 201 });
    const caminho = rota + "/" + evento.id;
    const cria = { ...ficha, maeId, nascimento: data, paiId, nome: "Cria", partoId: evento.id };
    await requisitar("POST", "/bois", { conta, dados: { ...cria, ID: "errado", paiId: outro }, status: 409 });
    const respostas = await Promise.all(["cria-1", "cria-2"].map(ID => fetch(api + "/bois", {
        method: "POST", headers: { Authorization: "Bearer " + conta.token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...cria, ID })
    })));
    assert.deepEqual(respostas.map(r => r.status).sort(), [201, 409]);
    const { boi } = await respostas.find(r => r.ok).json();
    for (const alteracao of [{ paiId: outro }, { maeId: destino }, { nascimento: null }, { nascimento: "2025-01-16" }]) {
        await requisitar("PATCH", "/bois/" + boi.id + "/genealogia", { conta, dados: { ...alteracao, revisaoGenetica: 0 }, status: 409 });
    }
    for (const arquivada of [false, true]) {
        if (arquivada) await requisitar("DELETE", "/bois/" + boi.id, { conta, dados: { revisaoGenetica: 0 } });
        for (const alteracao of [{ crias: 0 }, { crias: null }, { data: "2025-01-16" }, { matrizId: destino }, { tipo: "diagnostico", resultado: "negativa" }]) {
            await requisitar("PUT", caminho, { conta, dados: { ...dados, ...alteracao }, status: 409 });
        }
        await requisitar("PUT", rota + "/" + servico.id, { conta, dados: { ...cobertura, reprodutorId: outro }, status: 409 });
        await requisitar("DELETE", caminho, { conta, dados, status: 409 });
        await requisitar("POST", "/bois", { conta, dados: { ...cria, ID: "excedente" }, status: 409 });
    }
    await requisitar("PUT", caminho, { conta, dados: { ...dados, observacao: "Correção permitida" } });
});

test("desvincular exige o pai atual e a exclusão protege familiares compartilhados, doadores e arquivados", async () => {
    const conta = primeiraConta;
    const filho = await cadastrarParaCorrecao("filho-a", { paiId: { nome: "Pai externo" } });
    const fichaFilho = async () => (await requisitar("GET", "/bois", { conta })).find(item => item.id === filho);
    const { paiId } = await fichaFilho();
    const excluir = "/bois/genealogia/" + paiId;
    const rota = "/bois/" + filho + "/genealogia/paiId/";
    await requisitar("DELETE", excluir, { conta: segundaConta, status: 404 });
    await requisitar("DELETE", excluir, { conta, dados: { revisaoGenetica: 0 }, status: 409 });
    await requisitar("DELETE", rota + paiId, { conta: segundaConta, status: 404 });
    await requisitar("DELETE", rota + new ObjectId(), { conta, dados: { revisaoGenetica: 0 }, status: 409 });
    assert.equal((await fichaFilho()).paiId, paiId);
    await requisitar("DELETE", rota + paiId, { conta, dados: { revisaoGenetica: 0 } });
    assert.equal((await fichaFilho()).paiId, null);
    assert.equal((await fichaFilho()).filiacaoPai, null);
    const matriz = await cadastrarParaCorrecao("doadora-a", { tipo: "Matriz" });
    const eventos = "/relatorios/matrizes/" + matriz + "/eventos";
    const { evento } = await requisitar("POST", eventos, {
        conta, status: 201, dados: { tipo: "cobertura", metodo: "inseminacao", reprodutorId: paiId, data }
    });
    await requisitar("DELETE", excluir, { conta, dados: { revisaoGenetica: 0 }, status: 409 });
    await requisitar("DELETE", eventos + "/" + evento.id, { conta, dados: evento });
    await requisitar("DELETE", excluir, { conta, dados: { revisaoGenetica: 0 } });
    const segundo = await cadastrarParaCorrecao("filho-b", { maeId: { nome: "Mãe externa" } });
    const { maeId } = (await requisitar("GET", "/bois", { conta })).find(item => item.id === segundo);
    await requisitar("DELETE", "/bois/" + segundo, { conta, dados: { revisaoGenetica: 0 } });
    await requisitar("DELETE", "/bois/genealogia/" + maeId, { conta, dados: { revisaoGenetica: 0 }, status: 409 });
});

test("edições antigas não sobrescrevem uma filiação removida nem apagam uma ficha externa corrigida", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("revisao-arvore", { paiId: { nome: "Touro antigo" } });
    const obter = async () => (await requisitar("GET", "/bois", { conta })).find(item => item.id === id);
    const { paiId } = await obter();
    const caminho = "/bois/" + id + "/genealogia";
    const externo = "/bois/genealogia/" + paiId;
    const dados = { revisaoGenetica: 0 };
    await requisitar("DELETE", caminho + "/paiId/" + paiId, { conta, dados });
    await requisitar("PATCH", caminho, { conta, dados: { ...dados, paiId }, status: 409 });
    assert.equal((await obter()).paiId, null);
    await requisitar("PUT", externo, { conta, dados: { ...dados, nome: "Touro corrigido" } });
    await requisitar("PUT", externo, { conta, dados: { ...dados, nome: "Touro antigo" }, status: 409 });
    await requisitar("DELETE", externo, { conta, dados, status: 409 });
    const familiares = await requisitar("GET", "/bois/genealogia", { conta });
    const familiar = familiares.find(item => item.id === paiId);
    assert.equal(familiar.nome, "Touro corrigido");
    await requisitar("DELETE", externo, { conta, dados: { revisaoGenetica: familiar.revisaoGenetica } });
});

test("a ficha exige nova conferência se só o dia da pesagem mudou em outra aba", async () => {
    const conta = primeiraConta;
    const campos = { ...ficha, nome: "Peso original", ID: "qa-peso-data", peso: 31 };
    const { boi } = await requisitar("POST", "/bois", { conta, dados: campos, status: 201 });
    const rota = "/historico/" + boi.id;
    const [inicial] = await requisitar("GET", rota, { conta });
    const correcao = {
        ...campos, nome: "Correção", peso: 35, pesagemId: inicial.id,
        pesoAnterior: inicial.peso_pesagem, revisaoPesagem: inicial.revisao ?? 0
    };
    await requisitar("PUT", rota + "/" + inicial.id, { conta, dados: { data, peso: 31, revisao: 0 } });
    for (const revisaoPesagem of [0, undefined]) {
        await requisitar("PUT", "/bois/" + boi.id, { conta, dados: { ...correcao, revisaoPesagem }, status: 409 });
    }
    const atual = (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
    assert.deepEqual([atual.nome, atual.peso], [campos.nome, 31]);
    const [movida] = await requisitar("GET", rota, { conta });
    assert.deepEqual([movida.data_registro, movida.peso_pesagem, movida.revisao], [data, 31, 1]);
    await requisitar("PUT", "/bois/" + boi.id, { conta, dados: { ...correcao, revisaoPesagem: movida.revisao } });
    const corrigida = (await requisitar("GET", rota, { conta })).find(item => item.id === inicial.id);
    assert.deepEqual([corrigida.data_registro, corrigida.peso_pesagem, corrigida.revisao], [data, 35, 2]);
});

test("a data civil e o desempate diário coincidem na ficha, histórico e relatório", async () => {
    const conta = primeiraConta;
    const campos = { ...ficha, nome: "Pesagens mistas", ID: "qa-peso-fuso", peso: 300 };
    const { boi } = await requisitar("POST", "/bois", { conta, dados: campos, status: 201 });
    const rota = "/historico/" + boi.id;
    const [inicial] = await requisitar("GET", rota, { conta });
    const inicio = "2025-01-01";
    const fim = "2025-01-03";
    const fuso = "America/Sao_Paulo";
    await requisitar("PUT", rota + "/" + inicial.id, { conta, dados: { data: inicio, peso: 300, revisao: 0 } });
    const adicionar = async (peso, data_alteracao) => (await requisitar("POST", "/historico", {
        conta, dados: { boi_id: boi.id, peso, data_alteracao, fuso }, status: 201
    })).historico;
    const conferir = async (peso, indicador) => {
        const atual = (await requisitar("GET", "/bois", { conta })).find(item => item.id === boi.id);
        const [ultima] = await requisitar("GET", rota, { conta });
        const filtros = new URLSearchParams({ finalidade: "engorda", inicio, fim, animal: boi.id, fuso });
        const { linhas } = await requisitar("GET", "/relatorios?" + filtros, { conta });
        assert.deepEqual([atual.peso, ultima.peso_pesagem, linhas[0].ultima.valor], [peso, peso, peso]);
        assert.equal(linhas[0].indicador, indicador);
    };
    await adicionar(302, "2025-01-02T23:30:00-03:00");
    const final = await adicionar(305, fim);
    await conferir(305, 2.5);
    await adicionar(303, "2025-01-02T23:40:00-03:00");
    await conferir(305, 2.5);
    await requisitar("DELETE", rota + "/" + final.id, { conta, dados: { revisao: 0 } });
    await conferir(303, 3);
    await adicionar(306, fim);
    const repetida = await adicionar(307, fim);
    await conferir(307, 3.5);
    // Uma medição antiga sem dia explícito não pode cair para o fim da lista.
    await banco.collection("historicoBois").updateOne({ _id: new ObjectId(repetida.id) }, { $unset: { data_registro: "" } });
    await conferir(307, 3.5);
    await adicionar(304, "2025-01-02T23:50:00-03:00");
    await conferir(307, 3.5);
});

test("filiação sem evento respeita a idade da mãe e o intervalo entre partos nos dois sentidos", async () => {
    const conta = primeiraConta;
    const maeId = await cadastrarParaCorrecao("qa-idade-mae", { tipo: "Matriz", nascimento: "2024-01-02" });
    const nascimento = "2025-01-01";
    const cria = { ...ficha, ID: "qa-idade-cria", nome: "Cria", maeId, nascimento, filiacaoMae: "confirmada" };
    const incluir = (campos, status) => requisitar("POST", "/bois", { conta, dados: { ...cria, ...campos }, status });
    const alterar = (id, campos, status) => requisitar("PATCH", "/bois/" + id + "/genealogia", {
        conta, dados: { revisaoGenetica: 0, ...campos }, status
    });
    const parto = (data, status) => requisitar("POST", "/relatorios/matrizes/" + maeId + "/eventos", {
        conta, dados: { tipo: "parto", data, crias: 2 }, status
    });
    await incluir({ nascimento: "2024-01-03" }, 400);
    await incluir({ nascimento: "2024-12-31" }, 400);
    const { boi } = await incluir({}, 201);
    await alterar(maeId, { nascimento: "2024-12-31" }, 400);
    await alterar(boi.id, { nascimento: "2024-12-31" }, 400);
    await parto("2025-01-02", 409);
    await incluir({ ID: "qa-gemea" }, 201);
    await parto(nascimento, 201);
    await incluir({ ID: "qa-excedente" }, 409);
    await incluir({ ID: "qa-intervalo", nascimento: "2025-01-02" }, 400);
    await incluir({ ID: "qa-intervalo", nascimento: "2025-06-29" }, 400);
    const { boi: ultima } = await incluir({ ID: "qa-intervalo", nascimento: "2025-06-30" }, 201);
    await requisitar("DELETE", "/bois/" + ultima.id, { conta, dados: { motivoSaida: "venda", revisaoGenetica: 0 } });
    await parto("2025-07-01", 409);
    await parto("2025-06-30", 201);
});

test("a inclusão simultânea de uma cria e um parto incompatível só aceita um dos dois", async () => {
    const conta = primeiraConta;
    const maeId = await cadastrarParaCorrecao("qa-mae-simultanea", { tipo: "Matriz" });
    const headers = { Authorization: "Bearer " + conta.token, "Content-Type": "application/json" };
    const incluir = (rota, dados) => fetch(api + rota, { method: "POST", headers, body: JSON.stringify(dados) });
    const [cria, parto] = await Promise.all([
        incluir("/bois", { ...ficha, ID: "qa-cria-simultanea", nome: "Cria", maeId, nascimento: data, filiacaoMae: "confirmada" }),
        incluir("/relatorios/matrizes/" + maeId + "/eventos", { tipo: "parto", data: "2025-01-16" })
    ]);
    assert.deepEqual([cria.status, parto.status].sort(), [201, 409]);
    const animais = await requisitar("GET", "/bois", { conta });
    assert.equal(animais.some(animal => animal.maeId === maeId), cria.ok);
});

test("lactação inicial e filiação se validam mesmo sem parto registrado em Matrizes", async () => {
    const conta = primeiraConta;
    const maeId = await cadastrarParaCorrecao("qa-mae-lactacao", { tipo: "Leiteira", acompanhar_reproducao: true });
    const rota = "/relatorios/animais/" + maeId + "/lactacao";
    const cria = await cadastrarParaCorrecao("qa-sem-evento", { maeId, nascimento: data });
    const inicial = (inicio, status) => requisitar("PUT", rota, {
        conta, dados: { revisao: 0, inicial: { situacao: "lactacao", inicio } }, status
    });
    await inicial("2025-01-16", 409);
    await inicial(data, 200);
    await requisitar("PATCH", "/bois/" + cria + "/genealogia", {
        conta, dados: { revisaoGenetica: 0, nascimento: "2025-01-14" }, status: 409
    });
});

test("vacinação distingue o brinco na aplicação, na saída e na reutilização por outro animal", async () => {
    const conta = primeiraConta;
    const id = await cadastrarParaCorrecao("qa-brinco-1", { nome: "Original" });
    const vacinaId = new ObjectId().toString();
    await requisitar("POST", "/vacinacao/vacinas", { conta, dados: { id: vacinaId, nome: "Histórico" }, status: 201 });
    const plano = {
        id: new ObjectId().toString(), vacina_id: vacinaId, animais_ids: [id], nome: "Histórico",
        data_primeira_dose: data, quantidade_doses: 2, intervalo_dias: 7
    };
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    const doses = async () => (await requisitar("GET", "/vacinacao", { conta })).aplicacoes.filter(x => x.boi_id === id);
    const [pendente] = await doses();
    const editar = (nome, ID, revisaoGenetica) => requisitar("PUT", "/bois/" + id, {
        conta, dados: { ...ficha, nome, ID, revisaoGenetica }
    });
    await editar("Corrigida", "qa-brinco-2", 0);
    const confirmar = revisaoAnimal => requisitar("PATCH", "/vacinacao/aplicacoes/" + pendente._id, {
        conta, dados: { data_aplicacao: data, revisao: 0, vacinaId, revisaoVacina: 0, revisaoAnimal }
    });
    await confirmar(1);
    const identidade = { nome: "Corrigida", ID: "qa-brinco-2" };
    const aplicadas = await doses();
    assert.deepEqual(aplicadas[0].animal_aplicado, identidade);
    assert.equal(aplicadas[1].boi_identificacao, identidade.ID);
    await editar("Vendida", "qa-brinco-3", 1);
    await confirmar(2);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { motivoSaida: "venda", revisaoGenetica: 2 } });
    await cadastrarParaCorrecao("qa-brinco-1", { nome: "Outra" });
    const [aplicada, cancelada] = await doses();
    assert.deepEqual(aplicada.animal_aplicado, identidade);
    assert.equal(aplicada.vacina_aplicada.id, vacinaId);
    assert.equal(aplicada.cancelada, false);
    assert.equal(cancelada.cancelada, true);
    assert.equal(cancelada.animal_aplicado, undefined);
    for (const dose of [aplicada, cancelada]) {
        assert.deepEqual([dose.boi_nome, dose.boi_identificacao], ["Vendida", "qa-brinco-3"]);
    }
    // Uma dose antiga só guardava o brinco da criação do lote.
    await banco.collection("aplicacoes_vacina").updateOne({ _id: new ObjectId(aplicada._id) }, {
        $set: { boi_nome: "Original", boi_identificacao: "qa-brinco-1" }, $unset: { animal_aplicado: "" }
    });
    const [legada] = await doses();
    assert.deepEqual([legada.boi_nome, legada.boi_identificacao], ["Vendida", "qa-brinco-3"]);
    assert.equal(legada.animal_aplicado, undefined);
});

test("a consulta de arquivados isola contas, familiares e ativos e preserva a leitura dos legados", async () => {
    const conta = primeiraConta;
    const usuario_id = conta.usuario.id;
    const rota = "/bois/arquivados";
    const anteriores = await requisitar("GET", rota, { conta });
    const paiId = await cadastrarParaCorrecao("qa-pai-ativo", { tipo: "Reprodutor" }, conta);
    const mae = { _id: new ObjectId(), usuario_id, nome: "Mãe externa", sexo: "Fêmea", origem: "externo" };
    const legado = { _id: new ObjectId(), usuario_id, nome: "Antiga", ID: 110, origem: "arquivado" };
    await banco.collection("familiares").insertMany([mae, legado]);
    const id = await cadastrarParaCorrecao("qa-ficha", { paiId, maeId: String(mae._id), producao: "Dado privado" }, conta);
    const boi_id = new ObjectId(id);
    const dose = { boi_id, usuario_id, lote_vacinacao_id: new ObjectId(), numero_dose: 1 };
    await banco.collection("aplicacoes_vacina").insertMany([
        { ...dose, data_aplicacao: data, vacina_aplicada: { nome: "Vacina antiga" } },
        { ...dose, usuario_id: segundaConta.usuario.id, numero_dose: 2 }
    ]);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { motivoSaida: "venda", revisaoGenetica: 0 } });
    await requisitar("GET", rota, { status: 401 });
    await requisitar("GET", rota + "/" + id, { status: 401 });
    await requisitar("GET", rota + "/invalido", { conta, status: 400 });
    await requisitar("GET", rota + "/" + id, { conta: segundaConta, status: 404 });
    for (const outro of [paiId, mae._id]) await requisitar("GET", rota + "/" + outro, { conta, status: 404 });
    const lista = await requisitar("GET", rota, { conta });
    assert.equal(lista.length, anteriores.length + 2);
    assert.equal(lista[0].id, id);
    assert.equal(lista[0].motivoSaida, "venda");
    assert.ok(lista.find(item => item.id === String(legado._id)));
    assert.ok(!lista.some(item => [paiId, String(mae._id)].includes(item.id)));
    const antiga = await requisitar("GET", rota + "/" + legado._id, { conta });
    assert.equal(antiga.arquivadoEm, undefined);
    assert.deepEqual(antiga.pesagens, []);
    const ficha = await requisitar("GET", rota + "/" + id, { conta });
    assert.equal(ficha.pai.ID, "qa-pai-ativo");
    assert.equal(ficha.mae.nome, mae.nome);
    assert.equal(ficha.vacinacoes.length, 1);
    assert.equal(ficha.vacinacoes[0].nome, "Vacina antiga");
    assert.equal(ficha.pesagens[0].peso, 350);
    for (const item of [lista[0], ficha]) {
        assert.equal(item.dadosRestauracao, undefined);
        assert.equal(item.usuario_id, undefined);
    }
    await requisitar("PUT", "/bois/" + id, { conta, dados: { ...ficha, revisaoGenetica: 0 }, status: 404 });
});

test("restauração preserva histórico, perfil, vínculos e doses sem duplicar a pesagem", async () => {
    const conta = primeiraConta;
    const usuario_id = conta.usuario.id;
    const paiId = await cadastrarParaCorrecao("qa-retorno-pai", { tipo: "Reprodutor" });
    const id = await cadastrarParaCorrecao("qa-retorno", { paiId, tipo: "Leiteira", acompanhar_reproducao: true });
    const _id = new ObjectId(id);
    const filtro = { _id, usuario_id };
    const lote = new ObjectId();
    const loteMatriz = new ObjectId();
    await banco.collection("relatorioLotes").insertMany([
        { _id: lote, usuario_id, finalidade: "leite", chave: "qa-retorno" },
        { _id: loteMatriz, usuario_id, finalidade: "matriz", chave: "qa-retorno" }
    ]);
    const relatorio = { finalidade: "leite", lote_id: lote, meta: 12, dieta: "Pasto" };
    await banco.collection("bois").updateOne(filtro, { $set: { relatorio, lote_matrizes_id: loteMatriz } });
    const dose = { usuario_id, boi_id: _id, lote_vacinacao_id: new ObjectId() };
    await banco.collection("aplicacoes_vacina").insertMany([
        { ...dose, numero_dose: 1, data_aplicacao: data }, { ...dose, numero_dose: 2 }
    ]);
    const saida = revisaoGenetica => requisitar("DELETE", "/bois/" + id, {
        conta, dados: { revisaoGenetica, motivoSaida: "venda" }
    });
    await saida(0);
    const rota = "/bois/arquivados/" + id + "/restaurar";
    const dados = { revisaoArquivo: 1 };
    await requisitar("POST", rota, { dados, status: 401 });
    await requisitar("POST", rota, { dados, conta: segundaConta, status: 404 });
    await requisitar("POST", rota, { dados: {}, conta, status: 400 });
    await cadastrarParaCorrecao("qa-retorno");
    await requisitar("POST", rota, { dados, conta, status: 409 });
    await requisitar("POST", rota, { dados: { ...dados, novoID: "qa-retorno-2", peso: 2 }, conta });
    const ativo = await banco.collection("bois").findOne(filtro);
    assert.equal(ativo.ID, "qa-retorno-2");
    assert.equal(ativo.paiId, paiId);
    assert.equal(ativo.peso, ficha.peso);
    assert.equal(ativo.origem, undefined);
    assert.deepEqual(ativo.relatorio, relatorio);
    assert.deepEqual(ativo.lote_matrizes_id, loteMatriz);
    assert.equal(await banco.collection("familiares").findOne(filtro), null);
    const historico = await requisitar("GET", "/historico/" + id, { conta });
    assert.equal(historico.filter(item => item.peso_pesagem != null).length, 1);
    assert.equal(historico.find(item => item.tipo_registro === "retorno").motivoSaida, "venda");
    const doses = await banco.collection("aplicacoes_vacina").find(dose).sort({ numero_dose: 1 }).toArray();
    assert.equal(doses[0].data_aplicacao, data);
    assert.ok(doses[1].cancelada_em);
    await requisitar("POST", rota, { dados, conta, status: 404 });
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0 }, status: 409 });
    await saida(ativo.revisaoGenetica);
    await requisitar("POST", rota, { dados, conta, status: 409 });
});

test("lote revalida a seleção e separa mortes, conflitos e arquivos de outra conta", async () => {
    const conta = primeiraConta;
    const rota = "/bois/arquivados/";
    const arquivar = async (ID, motivoSaida, titular = conta) => {
        const id = await cadastrarParaCorrecao(ID, {}, titular);
        await requisitar("DELETE", "/bois/" + id, { conta: titular, dados: { motivoSaida, revisaoGenetica: 0 } });
        return { id, revisaoArquivo: 1 };
    };
    const normal = await arquivar("qa-lote-1", "venda");
    const morte = await arquivar("qa-lote-2", "morte");
    const conflito = await arquivar("qa-lote-3", "outra");
    const alheio = await arquivar("qa-lote-4", "venda", segundaConta);
    const animais = [normal, morte, conflito, alheio];
    const analisar = () => requisitar("POST", rota + "analisar-lote", { conta, dados: { animais } });
    const previa = await analisar();
    assert.deepEqual(previa[0].avisos, []);
    assert.match(previa[1].avisos[0], /morte/);
    assert.equal(previa[2].conflitoID, false);
    assert.equal(previa[3].ID, undefined);
    assert.ok(previa[3].erro);
    await cadastrarParaCorrecao("qa-lote-3");
    const posterior = await arquivar("qa-lote-5", "venda");
    await requisitar("POST", rota + "restaurar-lote", { conta, dados: { animais: [normal, normal] }, status: 400 });
    const resultado = await requisitar("POST", rota + "restaurar-lote", { conta, dados: { animais } });
    assert.deepEqual(resultado.map(item => item.success), [true, false, false, false]);
    for (const item of [morte, conflito, alheio, posterior]) {
        assert.ok(await banco.collection("familiares").findOne({ _id: new ObjectId(item.id) }));
    }
    await requisitar("POST", rota + alheio.id + "/restaurar", { conta: segundaConta, dados: alheio });
    const individual = rota + morte.id + "/restaurar";
    await requisitar("POST", individual, { conta, dados: morte, status: 409 });
    await requisitar("POST", individual, { conta, dados: { ...morte, avisosConfirmados: previa[1].avisos } });
});

test("exclusão individual remove apenas a ficha confirmada, seu histórico e as doses canceladas", async () => {
    const conta = primeiraConta;
    const usuario_id = conta.usuario.id;
    const id = await cadastrarParaCorrecao("qa-exclusao");
    const outro = await cadastrarParaCorrecao("qa-lote-preservado");
    const rota = "/bois/arquivados/" + id;
    const vacina = new ObjectId().toString();
    await requisitar("POST", "/vacinacao/vacinas", { conta, dados: { id: vacina, nome: "Teste de exclusão" }, status: 201 });
    const plano = {
        id: String(new ObjectId()), nome: "Lote compartilhado", vacina_id: vacina, animais_ids: [id, outro],
        quantidade_doses: 2, intervalo_dias: 15, data_primeira_dose: data
    };
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    await requisitar("GET", rota + "/impacto", { conta, status: 404 });
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0, motivoSaida: "outra" } });
    const reutilizado = await cadastrarParaCorrecao("qa-exclusao");
    const historico = banco.collection("historicoBois");
    await historico.insertMany([
        { usuario_id: new ObjectId(usuario_id), boi_id: new ObjectId(id), tipo_registro: "retorno" },
        { usuario_id: segundaConta.usuario.id, boi_id: id, peso: 400 }
    ]);
    await requisitar("GET", rota + "/impacto", { status: 401 });
    await requisitar("GET", rota + "/impacto", { conta: segundaConta, status: 404 });
    const impacto = await requisitar("GET", rota + "/impacto", { conta });
    assert.deepEqual(impacto.bloqueios, []);
    assert.deepEqual(impacto.quantidades, { historico: 2, pesagens: 1, canceladas: 1, lotes: 1 });
    const dados = { ...impacto, confirmar: true };
    await requisitar("DELETE", rota, { dados, status: 401 });
    await requisitar("DELETE", rota, { conta: segundaConta, dados: { ...dados, usuario_id }, status: 404 });
    await requisitar("DELETE", rota, { conta, dados: impacto, status: 400 });
    await requisitar("DELETE", rota, { conta, dados: { ...dados, revisaoArquivo: 0 }, status: 409 });
    await requisitar("DELETE", rota, { conta, dados: { ...dados, quantidades: {} }, status: 409 });
    await requisitar("DELETE", rota, { conta, dados });
    await requisitar("DELETE", rota, { conta, dados, status: 404 });
    await requisitar("GET", rota, { conta, status: 404 });
    assert.equal(await historico.countDocuments({ boi_id: { $in: [id, new ObjectId(id)] } }), 1);
    assert.ok(await historico.findOne({ boi_id: id, usuario_id: segundaConta.usuario.id }));
    assert.ok(await historico.findOne({ boi_id: reutilizado, usuario_id }));
    const lote = await banco.collection("lotes_vacinacao").findOne({ _id: new ObjectId(plano.id) });
    assert.deepEqual(lote.animais_ids.map(String), [outro]);
    assert.equal(lote.revisao, 1);
    assert.ok(await banco.collection("vacinas").findOne({ _id: new ObjectId(vacina) }));
    const doses = await banco.collection("aplicacoes_vacina").find({ lote_vacinacao_id: lote._id }).toArray();
    assert.deepEqual(doses.map(dose => String(dose.boi_id)), [outro]);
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

test("genealogia isola contas, reutiliza familiares e mantém vínculos após remoção", async () => {
    const conta = await criarConta("genealogia");
    const rota = "/bois/genealogia";
    const cadastrar = async (ID, dados = {}, status = 201) => (await requisitar("POST", "/bois", {
        conta, dados: { ...ficha, nome: "Animal " + ID, ID, ...dados }, status
    })).boi;
    await requisitar("GET", rota, { status: 401 });
    const matriz = await cadastrar("10", { tipo: "Matriz", nascimento: "2018-01-01" });
    const primeira = await cadastrar("11", { maeId: matriz.id, paiId: { composicao: [{ raca: "Angus", percentual: 100 }] } });
    const segunda = await cadastrar("12", { maeId: matriz.id, paiId: primeira.paiId });
    assert.equal(segunda.paiId, primeira.paiId);
    assert.equal((await requisitar("GET", "/bois", { conta })).length, 3);
    assert.deepEqual(await requisitar("GET", rota, { conta: segundaConta }), []);
    for (const paiId of [primeira.paiId, primeira.id]) {
        await requisitar("POST", "/bois", {
            conta: segundaConta, dados: { ...ficha, ID: "7782", nome: "Outra conta", paiId }, status: 400
        });
    }
    await requisitar("PUT", rota + "/" + primeira.paiId, {
        conta: segundaConta, dados: { nome: "Intruso" }, status: 404
    });
    await requisitar("PUT", rota + "/" + primeira.paiId, { conta, dados: { revisaoGenetica: 0, nome: "Touro" } });
    await cadastrar("13", { paiId: { nome: "Não salvar" }, maeId: primeira.paiId }, 400);
    const parentes = await requisitar("GET", rota, { conta });
    assert.equal(parentes.length, 1);
    assert.equal(parentes[0].nome, "Touro");
    await requisitar("PUT", "/bois/" + matriz.id, {
        conta, dados: { ...matriz, maeId: primeira.id }, status: 400
    });
    await requisitar("DELETE", "/bois/" + matriz.id, { conta, dados: { revisaoGenetica: 0 } });
    const arquivo = (await requisitar("GET", rota, { conta })).find(item => item.id === matriz.id);
    assert.equal(arquivo.origem, "arquivado");
    const { boi } = await requisitar("PUT", "/bois/" + primeira.id, {
        conta, dados: { ...ficha, ID: "11", nome: "Atualizado", sexo: "Fêmea" }
    });
    assert.equal(boi.maeId, matriz.id);
    assert.equal(boi.paiId, primeira.paiId);
});

test("edições simultâneas não formam um ciclo na árvore", async () => {
    const conta = segundaConta;
    const animais = [];
    for (const ID of ["890121", "890122"]) {
        const { boi } = await requisitar("POST", "/bois", {
            conta, dados: { ...ficha, nome: "Teste de ciclo", ID }, status: 201
        });
        animais.push(boi);
    }
    const respostas = await Promise.all(animais.map((animal, i) => fetch(api + "/bois/" + animal.id, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + conta.token },
        body: JSON.stringify({ ...animal, paiId: animais[1 - i].id })
    })));
    assert.deepEqual(respostas.map(resposta => resposta.status).sort(), [200, 400]);
});

test("a versão da ficha protege nome e brinco de uma correção de peso em outra aba", async () => {
    const conta = segundaConta;
    const inicial = { ...ficha, nome: "Antiga", ID: "qa-duas-abas", revisaoGenetica: 0 };
    const { boi } = await requisitar("POST", "/bois", { conta, dados: inicial, status: 201 });
    const rota = "/bois/" + boi.id;
    const [peso] = await requisitar("GET", "/historico/" + boi.id, { conta });
    const nova = { ...inicial, nome: "Atual", ID: "qa-atual" };
    const salvo = await requisitar("PUT", rota, { conta, dados: nova });
    const correcao = { pesagemId: peso.id, pesoAnterior: inicial.peso, peso: 365, revisaoPesagem: 0 };
    await requisitar("PUT", rota, { conta, dados: { ...inicial, ...correcao }, status: 409 });
    await requisitar("PUT", rota, { conta, dados: { ...inicial, revisaoGenetica: undefined }, status: 409 });
    const obter = async () => (await requisitar("GET", "/bois", { conta })).find(x => x.id === boi.id);
    assert.deepEqual(await obter(), salvo.boi);
    await requisitar("PUT", rota, { conta, dados: { ...nova, ...correcao, revisaoGenetica: salvo.boi.revisaoGenetica } });
    const renomear = { ...nova, nome: "Ficha antiga", revisaoGenetica: salvo.boi.revisaoGenetica };
    await requisitar("PUT", rota, { conta, dados: renomear, status: 409 });
    await requisitar("PUT", rota, { conta, dados: { ...renomear, ...correcao, peso: 370 }, status: 409 });
    const atual = await obter();
    assert.deepEqual([atual.nome, atual.ID, atual.peso], [nova.nome, nova.ID, 365]);
    const historico = await requisitar("GET", "/historico/" + boi.id, { conta });
    assert.deepEqual(historico.filter(x => x.peso_pesagem).map(x => x.peso_pesagem), [365]);
});

test("vacinação respeita nascimento, dose anterior e revisões ao reagendar e confirmar", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-doses", { nascimento: "2025-01-10" }, conta);
    const { vacina } = await requisitar("POST", "/vacinacao/vacinas", {
        conta, dados: { id: new ObjectId().toString(), nome: "Vacina A", fabricante: "Original" }, status: 201
    });
    const plano = {
        id: new ObjectId().toString(), vacina_id: vacina._id, nome: "Cronologia",
        animais_ids: [id], data_primeira_dose: data, quantidade_doses: 3, intervalo_dias: 7
    };
    await requisitar("POST", "/vacinacao/lotes", {
        conta, dados: { ...plano, data_primeira_dose: "2025-01-09" }, status: 400
    });
    const doses = async () => (await requisitar("GET", "/vacinacao", { conta })).aplicacoes
        .filter(x => x.lote_vacinacao_id === plano.id);
    assert.deepEqual(await doses(), []);
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    const novo = await cadastrarParaCorrecao("qa-novo", { nascimento: "2025-01-16" }, conta);
    const rotaLote = "/vacinacao/lotes/" + plano.id;
    await requisitar("PATCH", rotaLote, { conta, dados: { ...plano, animais_ids: [id, novo] }, status: 400 });
    assert.equal((await doses()).length, 1);
    const aplicar = (dose, dados, status = 200) => requisitar("PATCH", "/vacinacao/aplicacoes/" + dose._id,
        { conta, dados: { vacinaId: vacina._id, revisaoVacina: 0, ...dados }, status });
    const [primeira] = await doses();
    for (const campo of ["data_aplicacao", "data_prevista"]) {
        await aplicar(primeira, { [campo]: "2025-01-09" }, 400);
    }
    await aplicar(primeira, { data_aplicacao: "2099-01-01" }, 400);
    await aplicar(primeira, { data_aplicacao: data });
    await aplicar(primeira, { data_aplicacao: data });
    await requisitar("PATCH", rotaLote, { conta, dados: { ...plano, revisao: 0 }, status: 409 });
    await requisitar("PATCH", "/bois/" + id + "/genealogia", { conta, dados: { revisaoGenetica: 0, nascimento: "2025-01-16" }, status: 400 });
    const [, segunda] = await doses();
    assert.equal(segunda.data_prevista, "2025-01-22");
    for (const campo of ["data_aplicacao", "data_prevista"]) {
        await aplicar(segunda, { [campo]: "2025-01-14" }, 400);
    }
    await aplicar(segunda, { data_prevista: "2025-01-24", revisao: 0 });
    await aplicar(segunda, { data_prevista: data, revisao: 0 }, 409);
    await aplicar(segunda, { data_aplicacao: "2025-01-24", revisao: 0 }, 409);
    assert.equal((await doses())[1].data_prevista, "2025-01-24");
    await aplicar(segunda, { data_aplicacao: "2025-01-24", revisao: 1 });
    const todas = await doses();
    assert.equal(todas.length, 3);
    assert.equal(todas[2].data_prevista, "2025-01-31");

    // Representa uma aplicação gravada antes da introdução do histórico do produto.
    await banco.collection("aplicacoes_vacina").updateOne(
        { _id: new ObjectId(primeira._id) }, { $unset: { vacina_aplicada: "" } }
    );
    const rota = "/vacinacao/vacinas/" + vacina._id;
    const novos = { nome: "Vacina B", fabricante: "Atual", revisao: 0 };
    await requisitar("PATCH", rota, { conta, dados: novos });
    await requisitar("PATCH", rota, { conta, dados: { ...vacina, observacoes: "Antiga", revisao: 0 }, status: 409 });
    const lista = await requisitar("GET", "/vacinacao", { conta });
    assert.equal(lista.vacinas.find(x => x._id === vacina._id).fabricante, "Atual");
    for (const dose of (await doses()).slice(0, 2)) {
        assert.equal(dose.vacina_aplicada.nome, "Vacina A");
        assert.equal(dose.vacina_aplicada.fabricante, "Original");
    }
    await aplicar(todas[2], { data_aplicacao: "2025-01-31" }, 409);
    await aplicar(todas[2], { data_aplicacao: "2025-01-31", revisaoVacina: 1 });
    assert.equal((await doses())[2].vacina_aplicada.nome, "Vacina B");
});

test("a correção do nascimento e a confirmação simultânea de dose não invertem as datas", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-concorrencia", { nascimento: "2025-01-10" }, conta);
    const { vacina } = await requisitar("POST", "/vacinacao/vacinas", {
        conta, dados: { id: new ObjectId().toString(), nome: "Vacina concorrente" }, status: 201
    });
    const plano = {
        id: new ObjectId().toString(), vacina_id: vacina._id, nome: "Agenda",
        animais_ids: [id], data_primeira_dose: "2025-01-20", quantidade_doses: 1, intervalo_dias: 0
    };
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    const dose = async () => (await requisitar("GET", "/vacinacao", { conta })).aplicacoes.find(x => x.boi_id === id);
    const alterar = (rota, dados) => fetch(api + rota, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + conta.token },
        body: JSON.stringify(dados)
    });
    const respostas = await Promise.all([
        alterar("/vacinacao/aplicacoes/" + (await dose())._id, { data_aplicacao: data, vacinaId: vacina._id, revisaoVacina: 0 }),
        alterar("/bois/" + id + "/genealogia", { revisaoGenetica: 0, nascimento: "2025-01-16" })
    ]);
    // Se a ficha mudar primeiro, a confirmação tem uma referência desatualizada.
    const [aplicacao, fichaAnimal] = respostas;
    assert.deepEqual([aplicacao.status, fichaAnimal.status], aplicacao.ok ? [200, 400] : [409, 200]);
    const animal = (await requisitar("GET", "/bois", { conta })).find(x => x.id === id);
    const atual = await dose();
    assert.ok(animal.nascimento <= (atual.data_aplicacao || atual.data_prevista));
});

test("coberturas e tratos validam datas ao criar, mover, corrigir e mudar o nascimento", async () => {
    const conta = segundaConta;
    const rota = "/relatorios/registros";
    const nascimento = "2025-01-10";
    for (const tipo of ["reprodutor", "trato_animal"]) {
        const touro = tipo === "reprodutor";
        const animal = { tipo: touro ? "Reprodutor" : "Engorda", nascimento };
        const alvoId = await cadastrarParaCorrecao("qa-data-" + tipo, animal, conta);
        const destino = await cadastrarParaCorrecao("qa-destino-" + tipo, { ...animal, nascimento: "2025-01-16" }, conta);
        const dados = { tipo, alvoId, data, ...(touro ? { valor: 4 } : { fornecido: 7 }) };
        const invalidas = ["2025-01-09", "2099-01-01"];
        if (touro) invalidas.push(nascimento);
        for (const dia of invalidas) {
            await requisitar("PUT", rota, { conta, dados: { ...dados, data: dia }, status: 400 });
        }
        await requisitar("PUT", rota, { conta, dados });
        const consulta = "/relatorios?finalidade=" + (touro ? "reprodutor" : "engorda") +
            "&animal=" + alvoId + "&inicio=2025-01-01&fim=2025-01-31";
        const obter = async () => (await requisitar("GET", consulta, { conta })).linhas[0];
        const antes = await obter();
        const [item] = touro ? antes.medidas : antes.tratoIndividual;
        for (const ajuste of [...invalidas.map(data => ({ data })), { alvoId: destino }]) {
            await requisitar("PUT", rota + "/" + item.id, {
                conta, dados: { ...dados, revisao: item.revisao, ...ajuste }, status: 400
            });
        }
        await requisitar("PATCH", "/bois/" + alvoId + "/genealogia", {
            conta, dados: { revisaoGenetica: 0, nascimento: "2025-01-16" }, status: 400
        });
        assert.deepEqual(await obter(), antes);
        if (!touro) {
            await requisitar("PUT", rota, { conta, dados: { ...dados, data: nascimento } });
            await requisitar("PUT", rota, { conta, dados: { tipo, alvoId, data: "2099-01-01", planejado: 10 } });
        }
    }
    const nome = "Datas do trato coletivo";
    await requisitar("PUT", "/relatorios/lotes", { conta, dados: { nome, finalidade: "engorda" } });
    const { id } = (await requisitar("GET", "/relatorios/opcoes", { conta })).lotes.find(x => x.nome === nome);
    const plano = { tipo: "trato_lote", alvoId: id, data: "2099-01-01", planejado: 10 };
    await requisitar("PUT", rota, { conta, dados: plano });
    await requisitar("PUT", rota, { conta, dados: { ...plano, fornecido: 0 }, status: 400 });
});

test("uma aba antiga não apaga a meta, transfere a matriz ou altera o lote", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-perfil", { tipo: "Leiteira", acompanhar_reproducao: true }, conta);
    const perfil = "/relatorios/animais/" + id;
    const matrizes = "/relatorios/matrizes";
    const vinculo = matrizes + "/" + id + "/lote";
    const carregarPerfil = async () => (await requisitar("GET", "/relatorios/opcoes", { conta })).animais.find(a => a.id === id);
    const opcoes = () => requisitar("GET", matrizes + "/opcoes", { conta });
    const matriz = async () => (await opcoes()).matrizes.find(a => a.id === id);
    const nomes = ["QA Campo A", "QA Campo B"];
    for (const nome of nomes) {
        await requisitar("POST", matrizes + "/lotes", { conta, dados: { nome }, status: 201 });
    }
    const { lotes } = await opcoes();
    const [a, b] = nomes.map(nome => lotes.find(lote => lote.nome === nome));
    const inicial = await carregarPerfil();
    assert.equal(inicial.revisaoPerfil, 0);
    await requisitar("PUT", perfil, { conta, status: 409 });
    await requisitar("PUT", perfil, { conta, dados: { meta: 12.5 }, status: 409 });
    await requisitar("PUT", perfil, { conta, dados: { meta: 12.5, revisao: inicial.revisaoPerfil } });
    await requisitar("PUT", vinculo, { conta, dados: { loteId: a.id, revisao: 0 } });
    const antiga = await matriz();
    await requisitar("PUT", vinculo, { conta, dados: { loteId: b.id, revisao: antiga.revisaoLote } });
    for (const revisao of [undefined, null, "1", -1, antiga.revisaoLote]) {
        await requisitar("PUT", vinculo, { conta, dados: { loteId: null, revisao }, status: 409 });
    }
    assert.equal((await matriz()).loteId, b.id);
    for (const revisao of [undefined, inicial.revisaoPerfil]) {
        await requisitar("PUT", perfil, { conta, dados: { meta: null, dieta: "Feno", revisao }, status: 409 });
    }
    const salvo = await carregarPerfil();
    assert.equal(salvo.meta, 12.5);
    assert.equal(salvo.dieta, "");
    assert.equal(salvo.revisaoPerfil, 1);
    await requisitar("PUT", perfil, { conta, dados: { meta: salvo.meta, dieta: "Feno", revisao: salvo.revisaoPerfil } });
    assert.equal((await carregarPerfil()).dieta, "Feno");

    const rota = "/relatorios/lotes";
    const plano = { nome: "QA Piquete", finalidade: "engorda", meta: 1 };
    await requisitar("PUT", rota, { conta, dados: plano });
    const lote = async () => (await requisitar("GET", "/relatorios/opcoes", { conta })).lotes.find(l => l.nome === plano.nome);
    const dados = { ...plano, loteId: (await lote()).id };
    await requisitar("PUT", rota, { conta, dados, status: 409 });
    await requisitar("PUT", rota, { conta, dados: { ...dados, revisao: 0, meta: 1.5 } });
    await requisitar("PUT", rota, { conta, dados: { ...dados, dieta: "Pasto" }, status: 409 });
    assert.equal((await lote()).meta, 1.5);
});

test("a confirmação de saída precisa corresponder à identificação exibida", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-saida", {}, conta);
    const rota = "/bois/" + id;
    const novos = { ...ficha, nome: "Reidentificado", ID: "qa-nova-id", revisaoGenetica: 0 };
    const { boi } = await requisitar("PUT", rota, { conta, dados: novos });
    for (const revisaoGenetica of [undefined, 0]) {
        await requisitar("DELETE", rota, { conta, dados: { motivoSaida: "venda", revisaoGenetica }, status: 409 });
    }
    const arquivo = async () => (await requisitar("GET", "/bois/genealogia", { conta })).find(a => a.id === id);
    assert.equal(await arquivo(), undefined);
    assert.deepEqual((await requisitar("GET", "/bois", { conta })).find(a => a.id === id), boi);
    await requisitar("DELETE", rota, { conta, dados: { motivoSaida: "venda", revisaoGenetica: boi.revisaoGenetica } });
    const arquivado = await arquivo();
    assert.deepEqual([arquivado.nome, arquivado.ID], [novos.nome, novos.ID]);
});

test("omitir a revisão não permite sobrescrever nascimento, familiar ou diagnóstico", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-revisoes", {
        tipo: "Matriz", nascimento: "2020-01-01", paiId: { nome: "Original" }
    }, conta);
    const obter = async () => (await requisitar("GET", "/bois", { conta })).find(a => a.id === id);
    const externo = "/bois/genealogia/" + (await obter()).paiId;
    const animal = "/bois/" + id + "/genealogia";
    const matriz = "/relatorios/matrizes/" + id;
    const diagnostico = { tipo: "diagnostico", resultado: "confirmada", data, partoPrevisto: "2025-10-01" };
    const { evento } = await requisitar("POST", matriz + "/eventos", { conta, dados: diagnostico, status: 201 });
    const rota = matriz + "/eventos/" + evento.id;
    for (const [metodo, caminho, campo, novos, antigos] of [
        ["PATCH", animal, "revisaoGenetica", { nascimento: "2020-01-02" }, { nascimento: "2020-01-01" }],
        ["PUT", externo, "revisaoGenetica", { nome: "Corrigido" }, { nome: "Original" }],
        ["PUT", rota, "revisao", { ...diagnostico, partoPrevisto: "2025-10-10" }, diagnostico]
    ]) {
        await requisitar(metodo, caminho, { conta, dados: novos, status: 409 });
        await requisitar(metodo, caminho, { conta, dados: { ...novos, [campo]: 0 } });
        for (const revisao of [undefined, 0, null]) {
            await requisitar(metodo, caminho, { conta, dados: { ...antigos, [campo]: revisao }, status: 409 });
        }
    }
    const atual = await obter();
    assert.equal(atual.nascimento, "2020-01-02");
    const familiares = await requisitar("GET", "/bois/genealogia", { conta });
    assert.equal(familiares.find(a => a.id === atual.paiId).nome, "Corrigido");
    const detalhe = await requisitar("GET", matriz + "?ate=" + data, { conta });
    assert.equal(detalhe.partoPrevisto, "2025-10-10");
});

test("o total diário inclui as coberturas vinculadas, em qualquer ordem de gravação", async () => {
    const conta = segundaConta;
    const touro = await cadastrarParaCorrecao("qa-total", { tipo: "Reprodutor" }, conta);
    const origem = await cadastrarParaCorrecao("qa-total-a", { tipo: "Matriz" }, conta);
    const destino = await cadastrarParaCorrecao("qa-total-b", { tipo: "Matriz" }, conta);
    const a = "/relatorios/matrizes/" + origem + "/eventos";
    const b = "/relatorios/matrizes/" + destino + "/eventos";
    const cobertura = { tipo: "cobertura", metodo: "cobertura", data, reprodutorId: touro };
    const manual = { tipo: "reprodutor", alvoId: touro, data, valor: 0 };
    const diaSeguinte = "2025-01-16";
    const rota = "/relatorios/registros";
    const relatorio = async () => (await requisitar("GET",
        "/relatorios?finalidade=reprodutor&animal=" + touro + "&inicio=" + data + "&fim=" + diaSeguinte, { conta })).linhas[0];
    const { evento } = await requisitar("POST", a, { conta, dados: cobertura, status: 201 });
    await requisitar("PUT", rota, { conta, dados: manual, status: 409 });
    assert.equal((await relatorio()).indicador, 1);
    await requisitar("PUT", rota, { conta, dados: { ...manual, valor: 1 } });
    await requisitar("PUT", a + "/" + evento.id, {
        conta, dados: { ...cobertura, revisao: 0, observacao: "A mesma cobertura" }
    });
    await requisitar("POST", b, { conta, dados: cobertura, status: 409 });
    await requisitar("PUT", rota, { conta, dados: { ...manual, data: diaSeguinte } });
    const { medidas } = await relatorio();
    assert.deepEqual(medidas.map(m => m.valor), [1, 0]);
    await requisitar("PUT", rota + "/" + medidas[0].id, {
        conta, dados: { ...manual, revisao: medidas[0].revisao }, status: 409
    });
    await requisitar("PUT", a + "/" + evento.id, {
        conta, dados: { ...cobertura, revisao: 1, data: diaSeguinte, matrizId: destino }, status: 409
    });
    await requisitar("POST", b, { conta, dados: { ...cobertura, data: diaSeguinte, metodo: "inseminacao" }, status: 201 });
    await requisitar("PUT", rota, { conta, dados: { ...manual, valor: 3 } });
    await requisitar("POST", b, { conta, dados: cobertura, status: 201 });
    const linha = await relatorio();
    assert.equal(linha.indicador, 3);
    assert.equal(linha.registros, 2);

    // Registro legado abaixo das duas coberturas conhecidas. A leitura não regrava a ficha.
    const filtro = { _id: new ObjectId(medidas[0].id) };
    const registros = banco.collection("relatorioRegistros");
    await registros.updateOne(filtro, { $set: { valor: 0 } });
    const legado = await relatorio();
    assert.equal(legado.indicador, 2);
    assert.equal(legado.medidas[0].valorManual, 0);
    assert.equal((await registros.findOne(filtro)).valor, 0);
    await requisitar("DELETE", rota + "/" + legado.medidas[0].id, {
        conta, dados: { revisao: legado.medidas[0].revisao }
    });
    assert.equal((await relatorio()).indicador, 2);
});

test("um total manual zerado não pode coexistir com uma cobertura gravada simultaneamente", async () => {
    const conta = segundaConta;
    const touro = await cadastrarParaCorrecao("qa-simultaneo", { tipo: "Reprodutor" }, conta);
    const matriz = await cadastrarParaCorrecao("qa-simultanea", { tipo: "Matriz" }, conta);
    const rota = "/relatorios/matrizes/" + matriz;
    const enviar = (method, caminho, dados) => fetch(api + caminho, {
        method, headers: { "Content-Type": "application/json", Authorization: "Bearer " + conta.token },
        body: JSON.stringify(dados)
    });
    const [total, evento] = await Promise.all([
        enviar("PUT", "/relatorios/registros", { tipo: "reprodutor", alvoId: touro, data, valor: 0 }),
        enviar("POST", rota + "/eventos", { tipo: "cobertura", metodo: "cobertura", data, reprodutorId: touro })
    ]);
    assert.deepEqual([total.status, evento.status], total.ok ? [200, 409] : [409, 201]);
    const detalhe = await requisitar("GET", rota + "?ate=" + data, { conta });
    const consulta = "/relatorios?finalidade=reprodutor&animal=" + touro + "&inicio=" + data + "&fim=" + data;
    assert.equal((await requisitar("GET", consulta, { conta })).linhas[0].indicador, detalhe.eventos.length);
});

test("a dose aberta não muda de produto e a exclusão exige a revisão do cadastro exibido", async () => {
    const conta = segundaConta;
    const animal = await cadastrarParaCorrecao("qa-troca-dose", {}, conta);
    const catalogo = "/vacinacao/vacinas";
    const cadastrar = async nome => (await requisitar("POST", catalogo, {
        conta, dados: { id: new ObjectId().toString(), nome }, status: 201
    })).vacina._id;
    const a = await cadastrar("Produto A");
    const b = await cadastrar("Produto B");
    const plano = {
        id: new ObjectId().toString(), vacina_id: a, animais_ids: [animal], nome: "Troca",
        data_primeira_dose: data, quantidade_doses: 2, intervalo_dias: 7
    };
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    const lote = "/vacinacao/lotes/" + plano.id;
    const lista = () => requisitar("GET", "/vacinacao", { conta });
    const doses = async () => (await lista()).aplicacoes.filter(x => x.lote_vacinacao_id === plano.id);
    const [original] = await doses();
    const aplicar = (campos, status) => requisitar("PATCH", "/vacinacao/aplicacoes/" + original._id, {
        conta, dados: { data_aplicacao: data, revisao: 0, ...campos }, status
    });
    await requisitar("PATCH", lote, { conta, dados: { ...plano, vacina_id: b, revisao: 0 } });
    await aplicar({ vacinaId: a, revisaoVacina: 0 }, 409);
    await aplicar({}, 409);
    await requisitar("PATCH", catalogo + "/" + b, { conta, dados: { nome: "B corrigida", revisao: 0 } });
    await aplicar({ vacinaId: b, revisaoVacina: 0 }, 409);
    await aplicar({ vacinaId: b }, 409);
    assert.deepEqual(await doses(), [original]);
    const atual = { vacinaId: b, revisaoVacina: 1 };
    await aplicar({ ...atual, revisaoAnimal: 1 }, 409);
    await aplicar(atual, 200);
    await aplicar(atual, 200);
    await aplicar({ vacinaId: a, revisaoVacina: 0 }, 409);
    const historico = await doses();
    assert.equal(historico.length, 2);
    assert.equal(historico[0].vacina_aplicada.nome, "B corrigida");
    for (const [rota, revisao] of [[lote, 2], [catalogo + "/" + b, 1]]) {
        for (const dados of [{}, { revisao: 0 }, { revisao: revisao - 1 }]) {
            await requisitar("DELETE", rota, { conta, dados, status: 409 });
        }
        await requisitar("DELETE", rota, { conta, dados: { revisao } });
    }
    const resultado = await lista();
    assert.equal(resultado.lotes.find(x => x._id === plano.id).ativo, false);
    assert.equal(resultado.vacinas.find(x => x._id === b).ativo, false);
    assert.deepEqual(await doses(), historico);
});

test("relançar trato individual ou coletivo preserva campos vazios e aceita zero e edição explícita", async () => {
    const conta = segundaConta;
    const animal = await cadastrarParaCorrecao("qa-trato-parcial", {}, conta);
    const nome = "Trato parcial";
    await requisitar("PUT", "/relatorios/lotes", { conta, dados: { nome, finalidade: "engorda" } });
    const lote = (await requisitar("GET", "/relatorios/opcoes", { conta })).lotes.find(x => x.nome === nome);
    const rota = "/relatorios/registros";
    for (const [tipo, alvoId] of [["trato_animal", animal], ["trato_lote", lote.id]]) {
        const base = { tipo, alvoId, data };
        const salvar = campos => requisitar("PUT", rota, { conta, dados: { ...base, ...campos } });
        const consultar = () => banco.collection("relatorioRegistros").findOne({ tipo, alvo_id: alvoId, data });
        await salvar({ planejado: 12, fornecido: 8, observacao: "Feno" });
        await salvar({ planejado: 20, fornecido: null, observacao: "" });
        const parcial = await consultar();
        assert.equal(parcial.fornecido, 8);
        assert.equal(parcial.observacao, "Feno");
        await salvar({ fornecido: 0 });
        const atual = await consultar();
        assert.equal(atual.planejado, 20);
        assert.equal(atual.fornecido, 0);
        const editar = (revisao, status) => requisitar("PUT", rota + "/" + atual._id, {
            conta, dados: { ...base, revisao, planejado: null, fornecido: 5, observacao: "" }, status
        });
        await editar(parcial.revisao, 409);
        const ajuste = { ...base, revisao: atual.revisao, planejado: 30 };
        await requisitar("PUT", rota + "/" + atual._id, {
            conta, dados: { ...ajuste, data: "2099-01-01" }, status: 400
        });
        await requisitar("PUT", rota + "/" + atual._id, { conta, dados: ajuste });
        const ajustado = await consultar();
        assert.equal(ajustado.fornecido, 0);
        assert.equal(ajustado.observacao, "Feno");
        await editar(ajustado.revisao, 200);
        assert.equal((await consultar()).planejado, null);
        assert.equal((await consultar()).observacao, "");
        await Promise.all([salvar({ planejado: 3 }), salvar({ fornecido: 2 })]);
        const final = await consultar();
        assert.equal(final.planejado, 3);
        assert.equal(final.fornecido, 2);
    }
});

test("a troca de vacina e a confirmação simultânea nunca gravam o produto errado", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-dose-simultanea", {}, conta);
    const cadastrar = async nome => (await requisitar("POST", "/vacinacao/vacinas", {
        conta, dados: { id: new ObjectId().toString(), nome }, status: 201
    })).vacina._id;
    const original = await cadastrar("Original");
    const substituta = await cadastrar("Substituta");
    const plano = {
        id: new ObjectId().toString(), vacina_id: original, nome: "Aplicação simultânea",
        animais_ids: [id], data_primeira_dose: data, quantidade_doses: 2, intervalo_dias: 7
    };
    await requisitar("POST", "/vacinacao/lotes", { conta, dados: plano, status: 201 });
    const consultar = () => requisitar("GET", "/vacinacao", { conta });
    const dose = (await consultar()).aplicacoes.find(x => x.lote_vacinacao_id === plano.id);
    const alterar = (rota, dados) => fetch(api + "/vacinacao/" + rota, {
        method: "PATCH", headers: { "Content-Type": "application/json", Authorization: "Bearer " + conta.token },
        body: JSON.stringify({ revisao: 0, ...dados })
    });
    const [troca, aplicacao] = await Promise.all([
        alterar("lotes/" + plano.id, { ...plano, vacina_id: substituta }),
        alterar("aplicacoes/" + dose._id, { data_aplicacao: data, vacinaId: original, revisaoVacina: 0 })
    ]);
    assert.deepEqual([troca.status, aplicacao.status].sort(), [200, 409]);
    const resultado = await consultar();
    const doses = resultado.aplicacoes.filter(x => x.lote_vacinacao_id === plano.id);
    assert.equal(resultado.lotes.find(x => x._id === plano.id).vacina_id, troca.ok ? substituta : original);
    assert.equal(doses.length, troca.ok ? 1 : 2);
    assert.equal(doses[0].data_aplicacao, troca.ok ? null : data);
    assert.equal(doses[0].vacina_aplicada?.id, troca.ok ? undefined : original);
});

test("saída sem motivo ou parentes preserva a ficha e cancela apenas pendências da conta", async () => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-arquivo", { alimentacao: "Pasto" }, conta);
    const _id = new ObjectId(id);
    const usuario_id = conta.usuario.id;
    const aplicacoes = banco.collection("aplicacoes_vacina");
    const dose = { usuario_id, boi_id: _id, lote_vacinacao_id: new ObjectId() };
    const anterior = new Date("2025-01-01");
    await aplicacoes.insertMany([
        { ...dose, numero_dose: 1, data_aplicacao: data },
        { ...dose, numero_dose: 2, cancelada_em: anterior },
        { ...dose, numero_dose: 3 },
        { ...dose, numero_dose: 4, usuario_id: primeiraConta.usuario.id }
    ]);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0 } });
    const arquivo = await banco.collection("familiares").findOne({ _id, usuario_id });
    assert.equal(arquivo.origem, "arquivado");
    assert.equal(arquivo.versaoArquivo, 1);
    assert.equal(arquivo.revisaoArquivo, 1);
    assert.equal(arquivo.motivoSaida, null);
    assert.ok(arquivo.arquivadoEm instanceof Date);
    assert.equal(arquivo.dadosRestauracao.alimentacao, "Pasto");
    assert.equal(await banco.collection("bois").findOne({ _id }), null);
    assert.equal(await banco.collection("historicoBois").countDocuments({ boi_id: id }), 1);
    const arvore = await requisitar("GET", "/bois/genealogia", { conta });
    const familiar = arvore.find(item => item.id === id);
    assert.equal(familiar.origem, "arquivado");
    assert.equal(familiar.dadosRestauracao, undefined);

    const [aplicada, cancelada, pendente, alheia] = await aplicacoes.find({ boi_id: _id }).sort({ numero_dose: 1 }).toArray();
    assert.equal(aplicada.cancelada_em, undefined);
    assert.deepEqual(cancelada.cancelada_em, anterior);
    assert.equal(cancelada.motivoCancelamento, undefined);
    assert.deepEqual(pendente.cancelada_em, arquivo.arquivadoEm);
    assert.equal(pendente.motivoCancelamento, "saida_animal");
    assert.equal(alheia.cancelada_em, undefined);
});

test("falha ao encerrar a vacinação reverte a saída e o arquivo na mesma transação", async t => {
    const conta = segundaConta;
    const id = await cadastrarParaCorrecao("qa-reverter-arquivo", {}, conta);
    const filtro = { _id: new ObjectId(id), usuario_id: conta.usuario.id };
    const original = await banco.collection("bois").findOne(filtro);
    const vacinacaoDAO = require("../models/vacinacaoDAO");
    const rebanhoService = require("../services/rebanhoService");
    t.mock.method(vacinacaoDAO, "registrarSaidaAnimal", async () => {
        throw new Error("Falha simulada na vacinação");
    });

    await assert.rejects(rebanhoService.remover(filtro._id, filtro.usuario_id, "venda", 0), /Falha simulada/);
    assert.deepEqual(await banco.collection("bois").findOne(filtro), original);
    assert.equal(await banco.collection("familiares").findOne(filtro), null);
});

test("genealogia mantém arquivos anteriores à versão 1 sem preencher dados desconhecidos", async () => {
    const conta = segundaConta;
    const legado = {
        _id: new ObjectId(), usuario_id: conta.usuario.id, origem: "arquivado",
        ID: 710, nome: "Arquivo antigo", tipo: "Matriz", motivoSaida: "venda"
    };
    const familiares = banco.collection("familiares");
    await familiares.insertOne(legado);
    const arvore = await requisitar("GET", "/bois/genealogia", { conta });
    const animal = arvore.find(item => item.id === legado._id.toString());
    assert.equal(animal.ID, legado.ID);
    assert.equal(animal.origem, legado.origem);
    assert.equal(animal.motivoSaida, legado.motivoSaida);
    assert.deepEqual(await familiares.findOne({ _id: legado._id }), legado);
});

test("arquivo legado exige revisão, lote perdido exige novo aceite e falhas revertem a restauração", async t => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const _id = new ObjectId();
    const arquivo = { _id, usuario_id, ...ficha, ID: 87122, nome: "Legado", origem: "arquivado", producao: 0 };
    const familiares = banco.collection("familiares");
    await familiares.insertOne(arquivo);
    const rota = "/bois/arquivados/";
    const item = { id: String(_id), revisaoArquivo: 0 };
    const previa = async () => (await requisitar("POST", rota + "analisar-lote", {
        conta, dados: { animais: [item] }
    }))[0].avisos;
    const avisos = await previa();
    assert.match(avisos[0], /antigo/);
    await familiares.updateOne({ _id }, { $set: { "dadosRestauracao.relatorio": { lote_id: new ObjectId(), meta: 1 } } });
    await requisitar("POST", rota + item.id + "/restaurar", {
        conta, dados: { ...item, avisosConfirmados: avisos }, status: 409
    });
    const dados = { ...item, avisosConfirmados: await previa() };
    assert.equal(dados.avisosConfirmados.length, 2);
    const servico = require("../services/restauracaoService");
    const doses = banco.collection("aplicacoes_vacina");
    const dose = { usuario_id, boi_id: item.id, numero_dose: 1, lote_vacinacao_id: new ObjectId() };
    await doses.insertOne(dose);
    const falha = t.mock.method(require("../models/historicoDAO"), "registrar", async () => {
        throw new Error("Falha simulada no retorno");
    });
    await assert.rejects(servico.restaurar(usuario_id, dados), /Falha simulada/);
    falha.mock.restore();
    assert.deepEqual(await doses.findOne({ _id: dose._id }), dose);
    assert.ok(await familiares.findOne({ _id }));
    assert.equal(await banco.collection("bois").findOne({ _id }), null);
    const respostas = await Promise.allSettled([servico.restaurar(usuario_id, dados), servico.restaurar(usuario_id, dados)]);
    assert.equal(respostas.filter(item => item.status === "fulfilled").length, 1);
    const ativo = await banco.collection("bois").findOne({ _id });
    assert.equal(ativo.producao, 0);
    assert.ok((await doses.findOne({ _id: dose._id })).cancelada_em instanceof Date);
    assert.deepEqual(ativo.relatorio, { lote_id: null, meta: 1 });
    assert.equal(await banco.collection("historicoBois").countDocuments({ boi_id: item.id }), 1);
});

test("vínculos críticos surgidos após a prévia impedem a exclusão, inclusive nos formatos legados", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const _id = new ObjectId();
    const id = String(_id);
    const mae = new ObjectId();
    const arquivo = { _id, usuario_id, ID: 910, nome: "Legado", origem: "arquivado", maeId: String(mae), nascimento: data };
    await banco.collection("familiares").insertOne(arquivo);
    const rota = "/bois/arquivados/" + id;
    const previa = () => requisitar("GET", rota + "/impacto", { conta });
    const dados = { ...await previa(), confirmar: true };
    assert.equal(dados.revisaoArquivo, 0);
    assert.deepEqual(dados.bloqueios, []);
    const casos = [
        ["bois", { paiId: id }, /descendentes/],
        ["familiares", { maeId: _id, origem: "arquivado" }, /descendentes/],
        ["familiares", { paiId: id, origem: "externo" }, /descendentes/],
        ["eventosReprodutivos", { matriz_id: _id, tipo: "parto", data }, /reprodutivos/],
        ["eventosReprodutivos", { matriz_id: mae, reprodutor_id: _id, tipo: "cobertura", data }, /reprodutivos/],
        ["eventosReprodutivos", { matriz_id: mae, tipo: "parto", data }, /parto/],
        ["lactacoes", { animal_id: mae, inicial: { inicio: data } }, /parto/],
        ["lactacoes", { animal_id: _id, secagens: [data] }, /lactação/],
        ["relatorioRegistros", { alvo_id: id, tipo: "leite", data }, /produção/],
        ["relatorioRegistros", { alvo_id: id, tipo: "trato_animal", data }, /alimentação/],
        ["historicoBois", { boi_id: id, peso: 130, alimentacao: "Pasto" }, /alimentação/],
        ["historicoBois", { boi_id: id, dados_antigos: { producao: "10 L" } }, /produção/],
        ["historicoBois", { boi_id: id, usuario_id: null, peso: 130 }, /titularidade/],
        ["lotes_vacinacao", { animais_ids: [_id], usuario_id: null }, /titularidade/],
        ["aplicacoes_vacina", { boi_id: _id, data_aplicacao: data, cancelada_em: new Date() }, /doses/],
        ["aplicacoes_vacina", { boi_id: _id, data_aplicacao: null }, /doses/]
    ];
    for (const [colecao, campos, motivo] of casos) {
        const { insertedId } = await banco.collection(colecao).insertOne({ usuario_id, ...campos });
        assert.match((await previa()).bloqueios.join(" "), motivo);
        await requisitar("DELETE", rota, { conta, dados, status: 409 });
        assert.ok(await banco.collection(colecao).findOne({ _id: insertedId }));
        await banco.collection(colecao).deleteOne({ _id: insertedId });
    }
    await banco.collection("historicoBois").insertOne({ usuario_id, boi_id: id, peso: 250 });
    await requisitar("DELETE", rota, { conta, dados, status: 409 });
    assert.deepEqual(await banco.collection("familiares").findOne({ _id }), arquivo);
    await requisitar("DELETE", rota, { conta, dados: { ...await previa(), confirmar: true } });
});

test("a reversão inclui lote, doses e histórico e uma restauração concorrente não perde os registros", async t => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const id = await cadastrarParaCorrecao("qa-exclusao-atomica", {}, conta);
    const _id = new ObjectId(id);
    const lote = { _id: new ObjectId(), usuario_id, animais_ids: [_id] };
    const dose = { usuario_id, boi_id: _id, lote_vacinacao_id: lote._id, numero_dose: 1 };
    await banco.collection("lotes_vacinacao").insertOne(lote);
    await banco.collection("aplicacoes_vacina").insertOne(dose);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0 } });
    const servico = require("../services/exclusaoArquivadoService");
    const dados = { ...await servico.impacto(usuario_id, id), confirmar: true };
    const falha = t.mock.method(require("../models/geneticaDAO"), "retirarArquivo", async () => ({ deletedCount: 0 }));
    await assert.rejects(servico.excluir(usuario_id, id, dados), { status: 409 });
    falha.mock.restore();
    assert.deepEqual(await banco.collection("lotes_vacinacao").findOne({ _id: lote._id }), lote);
    assert.ok(await banco.collection("aplicacoes_vacina").findOne(dose));
    assert.ok(await banco.collection("historicoBois").findOne({ boi_id: id }));
    assert.ok(await banco.collection("familiares").findOne({ _id }));
    const resultados = await Promise.allSettled([
        servico.excluir(usuario_id, id, dados), require("../services/restauracaoService").restaurar(usuario_id, dados)
    ]);
    assert.equal(resultados.filter(item => item.status === "fulfilled").length, 1);
    const restaurado = resultados[1].status === "fulfilled";
    assert.equal(Boolean(await banco.collection("bois").findOne({ _id })), restaurado);
    assert.equal(Boolean(await banco.collection("historicoBois").findOne({ boi_id: id })), restaurado);
    assert.equal(Boolean(await banco.collection("aplicacoes_vacina").findOne(dose)), restaurado);
    assert.equal(await banco.collection("familiares").findOne({ _id }), null);
});

test("exclusão em lote isola contas, preserva bloqueados e revalida cada ficha confirmada", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const arquivos = banco.collection("familiares");
    const fichas = Array.from({ length: 7 }, (_, i) => ({
        _id: new ObjectId(), usuario_id, origem: "arquivado", nome: "Lote " + i, ID: 920 + i
    }));
    const [pai, filho, alterado, vacinado, desatualizado, externo, novo] = fichas;
    filho.paiId = String(pai._id);
    desatualizado.revisaoArquivo = 2;
    externo.usuario_id = primeiraConta.usuario.id;
    await arquivos.insertMany(fichas.slice(0, -1));
    const animais = fichas.slice(0, -1).map(item => ({ id: String(item._id), revisaoArquivo: 0 }));
    const rota = "/bois/arquivados/impacto-lote";
    const acao = "/bois/arquivados/excluir-lote";
    await requisitar("POST", rota, { status: 401 });
    await requisitar("POST", acao, { status: 401 });
    const { previaId, resultados } = await requisitar("POST", rota, { conta, dados: { animais, final: true } });
    assert.deepEqual(resultados.map(item => Boolean(item.bloqueios.length)), [true, false, false, false, true, true]);
    assert.match(resultados[0].bloqueios[0], /descendentes/);
    assert.match(resultados[5].bloqueios[0], /não encontrado/);
    const ids = animais.slice(1, 4).map(item => item.id);
    const dados = { previaId, ids, total: 3, inicio: 0, confirmacao: "EXCLUIR 3 ANIMAIS" };
    await arquivos.insertOne(novo);
    await banco.collection("historicoBois").insertOne({ usuario_id, boi_id: String(alterado._id), peso: 205 });
    await banco.collection("aplicacoes_vacina").insertOne({ usuario_id, boi_id: vacinado._id, data_aplicacao: data });
    for (const mudanca of [
        { ids: ids.slice().reverse() }, { ids: [String(novo._id), ...ids.slice(1)] },
        { total: 1, ids: [ids[0]], confirmacao: "EXCLUIR 1 ANIMAL" }
    ]) {
        await requisitar("POST", acao, { conta, dados: { ...dados, ...mudanca }, status: 409 });
    }
    await requisitar("POST", acao, { conta, dados: { ...dados, confirmacao: "SIM" }, status: 400 });
    const retorno = await requisitar("POST", acao, { conta, dados });
    assert.deepEqual(retorno.map(item => item.success), [true, false, false]);
    assert.match(retorno[1].erro, /mudaram/);
    assert.match(retorno[2].erro, /doses/);
    await requisitar("POST", acao, { conta, dados, status: 409 });
    for (const ficha of fichas) {
        assert.equal(Boolean(await arquivos.findOne({ _id: ficha._id })), ficha !== filho);
    }
    assert.ok(await banco.collection("historicoBois").findOne({ boi_id: String(alterado._id) }));
});

test("prévia exige titular, prazo e ordem dos grupos e aceita uma única reserva concorrente", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const previas = banco.collection("previasExclusao");
    assert.ok((await previas.indexes()).some(indice => indice.key.expiraEm && indice.expireAfterSeconds === 0));
    const arquivos = banco.collection("familiares");
    const fichas = Array.from({ length: 51 }, (_, i) => ({
        _id: new ObjectId(), usuario_id, origem: "arquivado", nome: "Grupo " + i, ID: 940 + i, revisaoArquivo: 1
    }));
    await arquivos.insertMany(fichas);
    const animais = fichas.map(item => ({ id: String(item._id), revisaoArquivo: 1 }));
    const analisar = (dados, status) => requisitar("POST", "/bois/arquivados/impacto-lote", { conta, dados, status });
    const excluir = (dados, status) => requisitar("POST", "/bois/arquivados/excluir-lote", { conta, dados, status });
    const { previaId } = await analisar({ animais: animais.slice(0, 50), final: false });
    const grupo = { previaId, total: 51, inicio: 0, ids: animais.slice(0, 50).map(i => i.id), confirmacao: "EXCLUIR 51 ANIMAIS" };
    const ultimo = { ...grupo, inicio: 50, ids: [animais[50].id] };
    await excluir(grupo, 409);
    await analisar({ previaId, animais: [animais[0]], final: true }, 409);
    await analisar({ previaId, animais: [animais[50]], final: true });
    await excluir(ultimo, 409);
    const _id = new ObjectId(previaId);
    await previas.updateOne({ _id }, { $set: { usuario_id: primeiraConta.usuario.id } });
    await excluir(grupo, 409);
    await previas.updateOne({ _id }, { $set: { usuario_id } });
    const primeiro = await excluir(grupo);
    assert.equal(primeiro.filter(item => item.success).length, 50);
    assert.ok(await arquivos.findOne({ _id: fichas[50]._id }));
    const servico = require("../services/exclusaoArquivadoService");
    const reservas = await Promise.allSettled([1, 2].map(() => servico.excluirLote(usuario_id, ultimo)));
    assert.equal(reservas.filter(r => r.value?.[0]?.success).length, 1);
    assert.equal(reservas.filter(r => r.reason?.status === 409).length, 1);
    assert.equal(await arquivos.findOne({ _id: fichas[50]._id }), null);
    const expirada = await previas.insertOne({
        usuario_id, pronta: true, processados: 0, elegiveis: [animais[0]], expiraEm: new Date(0)
    });
    await excluir({
        previaId: String(expirada.insertedId), inicio: 0, total: 1, ids: [animais[0].id], confirmacao: "EXCLUIR 1 ANIMAL"
    }, 409);
});

test("zero em manejo protege a pesagem mista e impede exclusão individual e em lote", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const id = await cadastrarParaCorrecao("qa-zero-manejo", {}, conta);
    const historico = banco.collection("historicoBois");
    const registro = { usuario_id, boi_id: id, peso: 150, producao: 0, data_alteracao: new Date(data) };
    await historico.insertOne(registro);
    await require("../models/historicoDAO").removerPesagem(registro, id, usuario_id);
    assert.deepEqual(await historico.findOne({ _id: registro._id }), { ...registro, pesagem_removida: true });
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0 } });
    const rota = "/bois/arquivados/" + id;
    const previa = () => requisitar("GET", rota + "/impacto", { conta });
    const impacto = await previa();
    assert.match(impacto.bloqueios.join(" "), /produção/);
    await requisitar("DELETE", rota, { conta, dados: { ...impacto, confirmar: true }, status: 409 });
    const item = { id, revisaoArquivo: impacto.revisaoArquivo };
    const lote = await requisitar("POST", "/bois/arquivados/impacto-lote", {
        conta, dados: { animais: [item], final: true }
    });
    assert.deepEqual(lote.resultados[0].bloqueios, impacto.bloqueios);
    assert.equal((await historico.findOne({ _id: registro._id })).producao, 0);
    const filtro = { _id: registro._id };
    await historico.updateOne(filtro, { $set: { producao: null, alimentacao: "" } });
    const livre = await previa();
    assert.deepEqual(livre.bloqueios, []);
    await historico.updateOne(filtro, { $set: { "dados_antigos.alimentacao": 0 } });
    await requisitar("DELETE", rota, { conta, dados: { ...livre, confirmar: true }, status: 409 });
    assert.equal((await historico.findOne(filtro)).dados_antigos.alimentacao, 0);
});

test("vacinação lê e cancela referências mistas só da conta e mantém aplicações e cancelamentos anteriores", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const id = await cadastrarParaCorrecao("qa-dose-legada", {}, conta);
    const vacinaId = String(new ObjectId());
    const lote = String(new ObjectId());
    await requisitar("POST", "/vacinacao/vacinas", { conta, dados: { id: vacinaId, nome: "Legada" }, status: 201 });
    await requisitar("POST", "/vacinacao/lotes", { conta, status: 201, dados: {
        id: lote, nome: "Doses antigas", vacina_id: vacinaId, animais_ids: [id],
        data_primeira_dose: data, quantidade_doses: 2, intervalo_dias: 7
    } });
    const doses = banco.collection("aplicacoes_vacina");
    const original = await doses.findOne({ boi_id: new ObjectId(id) });
    const misto = { boi_id: id, usuario_id: new ObjectId(usuario_id), lote_vacinacao_id: lote };
    await doses.updateOne({ _id: original._id }, { $set: misto });
    const agenda = async () => (await requisitar("GET", "/vacinacao", { conta })).aplicacoes.filter(d => d.boi_id === id);
    assert.equal((await agenda()).length, 1);
    await requisitar("PATCH", "/vacinacao/aplicacoes/" + original._id, { conta, dados: {
        data_aplicacao: data, revisao: 0, vacinaId, revisaoVacina: 0, revisaoAnimal: 0
    } });
    const anterior = new Date(data);
    const alheia = { ...misto, usuario_id: new ObjectId(primeiraConta.usuario.id), numero_dose: 3 };
    const semConta = { ...misto, usuario_id: null, numero_dose: 4 };
    await doses.insertMany([
        alheia, semConta, { ...misto, usuario_id, numero_dose: 5, cancelada_em: anterior },
        { ...misto, usuario_id, numero_dose: 6 }, { ...misto, boi_id: new ObjectId(id), numero_dose: 7 }
    ]);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { motivoSaida: "venda", revisaoGenetica: 0 } });
    const rota = "/bois/arquivados/" + id;
    const ficha = await requisitar("GET", rota, { conta });
    assert.deepEqual(ficha.vacinacoes.map(d => d.numero_dose).sort(), [1, 2, 5, 6, 7]);
    assert.ok(ficha.vacinacoes.every(d => d.nome === "Legada"));
    assert.equal((await agenda()).filter(d => d.cancelada).length, 4);
    const aplicada = await doses.findOne({ _id: original._id });
    assert.equal(aplicada.data_aplicacao, data);
    assert.equal(aplicada.cancelada_em, undefined);
    assert.deepEqual((await doses.findOne({ boi_id: id, numero_dose: 5 })).cancelada_em, anterior);
    assert.equal(await doses.countDocuments({ boi_nome: aplicada.boi_nome, motivoCancelamento: "saida_animal",
        lote_vacinacao_id: lote }), 3);
    for (const item of [alheia, semConta]) assert.deepEqual(await doses.findOne({ _id: item._id }), item);
    const impacto = await requisitar("GET", rota + "/impacto", { conta });
    assert.equal(impacto.quantidades.canceladas, 4);
    assert.match(impacto.bloqueios.join(" "), /doses/);
    assert.match(impacto.bloqueios.join(" "), /titularidade/);
    await requisitar("POST", rota + "/restaurar", { conta, dados: { revisaoArquivo: 1 } });
    assert.equal((await agenda()).filter(d => d.cancelada).length, 4);
});

test("retorno de arquivo antigo não reabre doses pendentes esquecidas pela saída", async () => {
    const conta = segundaConta;
    const usuario_id = conta.usuario.id;
    const id = await cadastrarParaCorrecao("qa-dose-retorno", {}, conta);
    await requisitar("DELETE", "/bois/" + id, { conta, dados: { revisaoGenetica: 0 } });
    const arquivo = await banco.collection("familiares").findOne({ _id: new ObjectId(id) });
    const dose = { boi_id: id, usuario_id: new ObjectId(usuario_id), numero_dose: 1, lote_vacinacao_id: new ObjectId() };
    const doses = banco.collection("aplicacoes_vacina");
    await doses.insertOne(dose);
    const rota = "/bois/arquivados/" + id;
    assert.equal((await requisitar("GET", rota, { conta })).vacinacoes.length, 1);
    assert.match((await requisitar("GET", rota + "/impacto", { conta })).bloqueios.join(" "), /doses/);
    await requisitar("POST", rota + "/restaurar", { conta, dados: { revisaoArquivo: 1 } });
    const atual = await doses.findOne({ _id: dose._id });
    assert.deepEqual(atual.cancelada_em, arquivo.arquivadoEm);
    assert.equal(atual.motivoCancelamento, "saida_animal");
});
