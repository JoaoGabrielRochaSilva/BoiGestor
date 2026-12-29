/*
    Acesso à API de relatórios e formatação das unidades exibidas na aba.
*/
const relatorioDados = (() => {
    const finalidades = {
        engorda: { nome: "Engorda", unidade: "kg/dia", casas: 2, medida: "kg", casasMedida: 1,
            meta: "kg/dia de ganho", grafico: "Peso médio nas datas com pesagem (kg)" },
        leite: { nome: "Leite", unidade: "L/dia", casas: 1, medida: "L", casasMedida: 1,
            meta: "L/dia", grafico: "Produção média por vaca nas datas registradas (L/dia)" },
        reprodutor: { nome: "Reprodutor", unidade: "coberturas", casas: 0, medida: "coberturas", casasMedida: 0,
            meta: "coberturas no período", grafico: "Coberturas registradas por data" }
    };
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;

    function requisitar(caminho, { dados, signal, metodo = dados === undefined ? "GET" : "PUT" } = {}) {
        return requisitarJson("/relatorios" + caminho, {
            metodo,
            dados, signal, mensagem: "Não foi possível concluir a operação de relatórios."
        });
    }

    function listar(filtros, signal) {
        const parametros = new URLSearchParams({ ...filtros, fuso });
        return requisitar("?" + parametros, { signal });
    }

    function metas(signal) {
        const parametros = new URLSearchParams({ fuso });
        return requisitar("/metas?" + parametros, { signal });
    }

    function medida(valor, unidade, casas = 2) {
        if (valor === null || valor === undefined) return "—";
        if (valor === 1 && unidade === "coberturas") unidade = "cobertura";
        return valor.toLocaleString("pt-BR", { maximumFractionDigits: casas }) + " " + unidade;
    }

    function salvarLactacao(id, dados) {
        return requisitar("/animais/" + encodeURIComponent(id) + "/lactacao", { dados: { ...dados, fuso } });
    }

    return { salvarLactacao, finalidades, requisitar, listar, metas, medida };
})();
