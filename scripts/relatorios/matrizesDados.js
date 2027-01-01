/*
    Consultas e lançamentos reprodutivos da aba Relatórios.
*/
const matrizesDados = (() => {
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;

    function requisitar(caminho, { metodo = "GET", dados, signal } = {}) {
        return requisitarJson("/relatorios/matrizes" + caminho, {
            metodo, dados, signal, mensagem: "Não foi possível concluir a operação de matrizes."
        });
    }

    function listar({ inicio, fim, lote }, signal) {
        const parametros = new URLSearchParams({ inicio, fim, fuso });
        if (lote) parametros.set("lote", lote);
        return requisitar("?" + parametros, { signal });
    }

    function detalhe(id, ate, signal) {
        const parametros = new URLSearchParams({ ate, fuso });
        return requisitar("/" + encodeURIComponent(id) + "?" + parametros, { signal });
    }

    function salvarEvento(matriz, eventoId, dados) {
        const caminho = "/" + encodeURIComponent(matriz) + "/eventos";
        return requisitar(eventoId ? caminho + "/" + encodeURIComponent(eventoId) : caminho, {
            metodo: eventoId ? "PUT" : "POST", dados: { ...dados, fuso }
        });
    }

    return {
        listar, detalhe, salvarEvento,
        removerEvento: (matriz, evento) => requisitar("/" + encodeURIComponent(matriz) + "/eventos/" + encodeURIComponent(evento.id), {
            metodo: "DELETE", dados: { revisao: evento.revisao }
        }),
        opcoes: signal => requisitar("/opcoes", { signal }),
        cadastrarLote: nome => requisitar("/lotes", { metodo: "POST", dados: { nome } }),
        vincularLote: (matriz, loteId, revisao) => requisitar("/" + encodeURIComponent(matriz) + "/lote", {
            metodo: "PUT", dados: { loteId, revisao }
        })
    };
})();
