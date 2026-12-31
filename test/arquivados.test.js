const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

function carregar(contexto = {}) {
    const codigo = readFileSync(join(__dirname, "../scripts/arquivadosDados.js"), "utf8");
    return runInNewContext(codigo + "\narquivadosDados", contexto);
}

const animais = [
    { ID: 17, nome: "Pérola", tipo: "Matriz", raca: "Nelore", motivoSaida: "venda", diaSaida: "2025-01-31" },
    { ID: "018", nome: "Lua", tipo: "Leiteira", motivoSaida: "morte", diaSaida: "2025-02-01" },
    { ID: 12, nome: "Pérola antiga", diaSaida: "" }
];

test("combina texto, identificação, motivo e limites inclusivos sem alterar a lista", () => {
    const { filtrar } = carregar();
    for (const busca of ["#17", " PEROLA ", "matriz", "nelore"]) {
        assert.deepEqual(filtrar(animais, {
            busca, motivo: "venda", inicio: "2025-01-31", fim: "2025-01-31"
        }), [animais[0]]);
    }
    assert.deepEqual(filtrar(animais, { motivo: "ausente" }), [animais[2]]);
    assert.deepEqual(filtrar(animais, { inicio: "2025-02-01" }), [animais[1]]);
    assert.deepEqual(filtrar(animais, { fim: "2025-01-31" }), [animais[0]]);
    assert.equal(filtrar(animais, {}).length, 3);
});

test("dia de saída usa o horário local e não inventa uma data para arquivos antigos", () => {
    const { diaSaida } = carregar();
    assert.equal(diaSaida(new Date(2025, 1, 1, 23, 59).toISOString()), "2025-02-01");
    for (const valor of [undefined, null, "inválida"]) assert.equal(diaSaida(valor), "");
});

test("a leitura usa a sessão, propaga cancelamento e distingue resposta inválida de lista vazia", async () => {
    const { signal } = new AbortController();
    const dados = carregar({ requisitarJson: async (rota, opcoes) => {
        assert.equal(rota, "/bois/arquivados");
        assert.equal(opcoes.signal, signal);
        return [];
    } });
    assert.equal((await dados.listar(signal)).length, 0);
    await assert.rejects(carregar({ requisitarJson: async () => ({}) }).listar(), /inválida/);
});

test("prévia identifica conflitos inclusive em páginas distintas e não envia a ficha na gravação", async () => {
    const arquivos = Array.from({ length: 51 }, (_, i) => ({
        id: String(i), revisaoArquivo: i, nome: "Teste", ID: i % 50
    }));
    const chamadas = [];
    const dados = carregar({ requisitarJson: async (rota, { dados }) => {
        chamadas.push([rota, dados.animais.length]);
        return dados.animais.map(item => {
            assert.deepEqual(Object.keys(item), ["id", "revisaoArquivo"]);
            return { id: item.id, ID: arquivos[item.id].ID, avisos: item.id === "1" ? ["Morte"] : [] };
        });
    } });
    const itens = await dados.analisar(arquivos, true);
    assert.equal(itens.filter(item => !item.impedimentos.length).length, 48);
    assert.match(itens[50].impedimentos[0], /repetido/);
    assert.match(itens[0].impedimentos[0], /repetido/);
    assert.equal(itens[1].impedimentos[0], "Morte");
    await dados.restaurarLote(itens.filter(item => !item.impedimentos.length).map(item => item.animal));
    assert.deepEqual(chamadas.map(item => item[1]), [50, 1, 48]);
});

test("restauração individual envia apenas a revisão, o novo brinco e os avisos da prévia", async () => {
    const dados = carregar({ requisitarJson: async (rota, opcoes) => {
        assert.equal(rota, "/bois/arquivados/abc/restaurar");
        assert.equal(opcoes.metodo, "POST");
        assert.deepEqual(JSON.parse(JSON.stringify(opcoes.dados)), {
            id: "abc", revisaoArquivo: 0, novoID: "001", avisosConfirmados: ["Arquivo antigo"]
        });
    } });
    await dados.restaurar({ id: "abc", animal: { id: "abc", nome: "Sol" }, avisos: ["Arquivo antigo"] }, "001");
});
