/* Paginação e atualização das tabelas da área autenticada. */

// Painel e Animais compartilham uma instância de paginação.
let dataTable = null;
function aparecerTabela(idTable) {
    if (dataTable)
        dataTable.destroy();

    dataTable = criarTabelaPaginada(document.querySelector(idTable));
}

// Compartilha a paginação usada em Animais com as tabelas das outras abas.
function criarTabelaPaginada(tabela, { sortable = true } = {}) {
    return new simpleDatatables.DataTable(tabela, {
        searchable: false,
        sortable,
        paging: true,

        perPage: 10,
        perPageSelect: false,

        fixedHeight: false,

        labels: {
            placeholder: "Pesquisar...",
            perPage: "{select} registros por página",
            noRows: "Nenhum registro encontrado",
            info: "Mostrando {start} até {end} de {rows} registros"
        }
    });
}

const tabelasPaginadas = new Map();

function atualizarTabelaPaginada(id, preencher, { manterPagina = true, sortable = true } = {}) {
    const anterior = tabelasPaginadas.get(id);
    anterior?.instancia.destroy();
    tabelasPaginadas.delete(id);

    const tabela = document.getElementById(id);
    if (!preencher(tabela) || typeof simpleDatatables === "undefined") return;

    const instancia = criarTabelaPaginada(tabela, { sortable });
    const estado = { instancia, pagina: 1 };
    tabelasPaginadas.set(id, estado);
    instancia.on("datatable.page", pagina => { estado.pagina = pagina; });

    const pagina = Math.min(manterPagina ? anterior?.pagina ?? 1 : 1, instancia.totalPages);
    if (pagina > 1) instancia.page(pagina);
}
