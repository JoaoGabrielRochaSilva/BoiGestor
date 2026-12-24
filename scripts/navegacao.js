/* 
    Aqui ficam as funções que mexem com a navegação do site
*/

// Verifica se o user esta logado
$(window).ready(function() {
    for (const botao of document.querySelectorAll("button[data-aba]")) {
        botao.addEventListener("click", () => clicou(botao.dataset.aba));
    }

    const acoes = new Map(Object.entries({
        loginOut, encolherMenu, editarTela, linhaDoTempo, removerAnimal, limparFiltro
    }));
    for (const botao of document.querySelectorAll("button[data-acao]")) {
        const acao = acoes.get(botao.dataset.acao);
        if (acao) botao.addEventListener("click", () => acao(botao));
    }
    document.getElementById("formFiltroAnimais").addEventListener("submit", evento => {
        evento.preventDefault();
        aplicarFiltro();
    });

    if (!obterTokenSessao()) {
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

    if (botao == "Painel") {
        montarResumoGeral();
        
        montarGraficos();

        mostrarTabelaRebanho(botao);
        return;

    } else if (botao == "Animais") {
        mostrarTabelaRebanho(botao);
        return;

    } else if (botao == "Relatório") {
        relatorioInterface.abrir();
        return;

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
}

