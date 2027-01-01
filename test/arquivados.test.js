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

test("a prévia de exclusão recusa outro animal, revisão desatualizada ou resposta incompleta", async () => {
    const animal = { id: "a", revisaoArquivo: 2 };
    const previa = { ...animal, bloqueios: [], quantidades: { historico: 1, pesagens: 1, lotes: 0, canceladas: 0 } };
    for (const alteracao of [{ id: "b" }, { revisaoArquivo: 1 }, { bloqueios: null }, { quantidades: null }, { quantidades: {} }]) {
        const dados = carregar({ requisitarJson: async () => ({ ...previa, ...alteracao }) });
        await assert.rejects(dados.impactoExclusao(animal), /ficha mudou/);
    }
});

test("exclusão individual envia a referência e o impacto confirmados, sem dados de conta", async () => {
    const animal = { id: "abc", usuario_id: "outra" };
    const quantidades = { historico: 2, pesagens: 1, canceladas: 1, lotes: 1 };
    const signal = new AbortController().signal;
    const dados = carregar({ requisitarJson: async (rota, opcoes) => {
        if (!opcoes.metodo) {
            assert.equal(rota, "/bois/arquivados/abc/impacto");
            assert.equal(opcoes.signal, signal);
            return { ...animal, revisaoArquivo: 0, quantidades, bloqueios: [] };
        }
        assert.equal(rota, "/bois/arquivados/abc");
        assert.equal(opcoes.metodo, "DELETE");
        assert.deepEqual(JSON.parse(JSON.stringify(opcoes.dados)), {
            id: "abc", revisaoArquivo: 0, quantidades, confirmar: true
        });
        return { id: "abc", success: true };
    } });
    await dados.excluirPermanentemente(await dados.impactoExclusao(animal, signal));
});

test("exclusão agrupa apenas elegíveis na ordem da prévia e soma seus registros", async () => {
    const fichas = Array.from({ length: 52 }, (_, i) => ({ id: String(i), revisaoArquivo: 1 }));
    const chamadas = [];
    const dados = carregar({ requisitarJson: async (rota, { dados }) => {
        chamadas.push(dados);
        if (rota.endsWith("excluir-lote")) return dados.ids.map(id => ({ id, success: id !== "4" }));
        return {
            previaId: "previa",
            resultados: dados.animais.map(item => ({
                ...item, bloqueios: item.id === "1" ? ["Filho"] : [],
                quantidades: { historico: 2, pesagens: 1, canceladas: 0, lotes: 0 }
            }))
        };
    } });
    const previa = await dados.analisarExclusaoLote(fichas);
    assert.equal(previa.totais.historico, 102);
    assert.equal(previa.bloqueados[0].motivo, "Filho");
    assert.equal(chamadas[0].final, false);
    assert.equal(chamadas[1].final, true);
    assert.equal(chamadas[1].previaId, "previa");
    const { resultados } = await dados.excluirLote(previa, "EXCLUIR 51 ANIMAIS");
    assert.equal(chamadas[2].ids.length, 50);
    assert.equal(chamadas[2].ids.includes("1"), false);
    assert.equal(chamadas[3].inicio, 50);
    assert.equal(chamadas[3].ids[0], "51");
    assert.equal(resultados.length, 51);
    assert.equal(resultados[3].success, false);
});

test("interrompe sem repetir grupos quando a resposta é incompleta ou a conexão cai", async () => {
    const elegiveis = Array.from({ length: 151 }, (_, i) => ({ id: String(i) }));
    for (const falha of [() => [], () => { throw new Error("Falha de rede"); }]) {
        let chamadas = 0;
        const dados = carregar({ requisitarJson: async (rota, { dados }) => {
            chamadas++;
            return dados.inicio === 0 ? dados.ids.map(id => ({ id, success: true })) : falha();
        } });
        const retorno = await dados.excluirLote({ previaId: "p", elegiveis }, "EXCLUIR 151 ANIMAIS");
        assert.equal(chamadas, 2);
        assert.equal(retorno.resultados.length, 50);
        assert.equal(retorno.pendentes, 50);
        assert.ok(retorno.interrupcao);
    }
    const dados = carregar({ requisitarJson: async () => ({ previaId: "p", resultados: [] }) });
    await assert.rejects(dados.analisarExclusaoLote(elegiveis), /incompleta/);
});
