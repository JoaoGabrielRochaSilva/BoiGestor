/* 
    Aqui ficam as funções que mexem com a navegação do site
*/

// Verifica se o user esta logado
$(window).ready(function() {
    for (const botao of document.querySelectorAll("button[data-aba]")) {
        botao.addEventListener("click", () => clicou(botao.dataset.aba));
    }

    const acoes = new Map(Object.entries({
        loginOut, encolherMenu, adicionar, editarTela, linhaDoTempo,
        Salvar, removerAnimal, aplicarFiltro, limparFiltro
    }));
    for (const botao of document.querySelectorAll("button[data-acao]")) {
        const acao = acoes.get(botao.dataset.acao);
        if (acao) botao.addEventListener("click", () => acao(botao));
    }

    let logado = localStorage.getItem("logado");

    if (logado !== "true") {
        window.location.href = "Login/login.html";
    } else {
        // Abre direto na parte painel e inicia o sistema
        $(document).ready(function() {
            iniciarSistema();
        });
    }
});

// Principal função de navegação do site
function clicou(botao) {
    mostraDiv(botao);
    let divtab;
    let idTable;

    if (botao == "Painel") {
        montarResumoGeral();
        
        montarGraficos();

        mostrarTabelaRebanho(botao);
        return;

    } else if (botao == "Animais") {
        mostrarTabelaRebanho(botao);
        return;

    } else if (botao == "Relatório") {
        montarGraficosRelatorio();

        divtab = montarTabela(2, `<h1>Relatório de Desempenho</h1><p>Alimentação e produção do rebanho</p> <button type="button" command="show-modal" commandfor="filterAnimais"><i class="fa-solid fa-filter"></i> Filtrar </button>`, bois);

        $("#Relatório").children(".divtable").remove(); // Remove a tabela para manter ela atualizada
        $("#Relatório").append(divtab);
        idTable = "#tableRelatorio";

    } else if (botao == "Vacinação") {
        vacinacaoInterface.abrir();
        return;

    } else if (botao === 'Estatistica') {
        const iframe = document.querySelector('#Estatistica iframe');
        if (!iframe.src) {
            iframe.src = "https://app.powerbi.com/view?r=eyJrIjoiNDg3M2FlMDktZjYxMS00YjczLWIxYzAtZTlhOTJjNTc5ZWVhIiwidCI6IjgzYmE0NWIzLTEwYWQtNDQ1Mi1hNDAxLTdiZmQwN2I3NDY4OCJ9&pageView=oneColumn";
        }
    }else if (botao === 'perfilAnimal'){
        //talvez mostrar os dados do animal por meio de uma tabela?
    }
    aparecerTabela(divtab, idTable);
}

