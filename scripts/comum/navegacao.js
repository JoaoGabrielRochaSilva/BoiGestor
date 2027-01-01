/* Navegação e menus da área autenticada. */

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

    acompanharSessao();
    if (!sessaoDaPaginaAtiva()) {
        redirecionarParaLogin();
    } else {
        iniciarSistema();
    }
});

// O menu só fica disponível após a primeira leitura válida do rebanho.
function clicou(botao, cobertura) {
    if (!Array.isArray(bois)) return;
    const anterior = QualAba();
    if (anterior === "Relatório" && botao !== anterior) {
        fecharAvisoFormulario(document.getElementById("filtrosRelatorio"));
    }
    fecharMenuAnimal();
    mostraDiv(botao);
    sincronizarMenus();
    atualizarExibicaoRebanho();
    if (anterior && (botao === "Painel" || botao === "Animais")) revalidarRebanho();

    if (botao === "Genética") return geneticaInterface.abrir();

    if (botao == "Relatório") {
        relatorioInterface.abrir(cobertura);
    } else if (botao == "Vacinação") {
        vacinacaoInterface.abrir();
    } else if (botao === 'Estatistica') {
        const iframe = document.querySelector('#Estatistica iframe');
        if (!iframe.src) {
            iframe.addEventListener("load", () => {
                document.querySelector("#Estatistica [role=status]").hidden = true;
                iframe.hidden = false;
            }, { once: true });
            iframe.src = "https://app.powerbi.com/view?r=eyJrIjoiNDg3M2FlMDktZjYxMS00YjczLWIxYzAtZTlhOTJjNTc5ZWVhIiwidCI6IjgzYmE0NWIzLTEwYWQtNDQ1Mi1hNDAxLTdiZmQwN2I3NDY4OCJ9&pageView=oneColumn";
        }
    }
}

// Aguarde o fim do redimensionamento antes de recalcular o menu.
let resizeTimeout;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(redimensionarMenu, 250);
});

// O menu lateral e o menu móvel devem destacar a mesma aba.
function sincronizarMenus() {
    const aba = QualAba();
    for (const botao of document.querySelectorAll("button[data-aba]")) {
        botao.classList.toggle("ativo", botao.dataset.aba === aba);
        botao.setAttribute("aria-pressed", String(botao.dataset.aba === aba));
    }
}

function redimensionarMenu() {
    if ($("#seta").length === 0) return;

    if (window.innerWidth <= 850) {
        $(".span-menu").hide();
        $("header").css("width", "100%");
        $("#cabeçalho > img").css("width", "10%");
        $("#titulo, h1").show();
        $("#titulo > h2").hide();
        $(".left, .right").hide();
    } else {
        $(".left, .right").show();
        $("#titulo > h2").show();
        if ($("#seta").hasClass("right")) {
            $("#seta").removeClass("right");
            $("#seta").addClass("left");
            encolherMenu($("#seta").get(0));
        } else {
            $("#seta").removeClass("left");
            $("#seta").addClass("right");
            encolherMenu($("#seta").get(0));
        }
    }

    // Feche o menu móvel ao voltar para o layout com barra lateral.
    const menuHamburguer = document.querySelector("#menu-hamburguer");
    if (window.innerWidth > 600 && menuHamburguer && menuHamburguer.matches(':popover-open'))
        menuHamburguer.hidePopover();

    sincronizarMenus();
}

function QualAba() {
    const abas = document.querySelectorAll(".divs");
    for (const aba of abas) {
        if (aba.style.display == "block")
            return aba.id;
    }
}

function encolherMenu(bot) {
    const header = $("header");
    const logo = $("#cabeçalho > img");
    const body = $("body");
    const titulo = $("#titulo");
    const spanMenu = $(".span-menu");
    const nav = $("header > nav");

    const recolher = bot.classList.contains("left");
    bot.setAttribute("aria-label", recolher ? "Expandir menu" : "Recolher menu");
    bot.setAttribute("aria-expanded", String(!recolher));
    if (recolher) {
        body.css("grid-template-columns", "5% 95%");
        header.css("width", "5%");

        spanMenu.hide();
        titulo.hide();
        logo.css("width", "100%");
        nav.css("align-items", "center");

        bot.innerHTML = `<i class="fa-solid fa-angle-right"></i>`;
        bot.classList.remove("left");
        bot.classList.add("right");
    } else {
        body.css("grid-template-columns", "19% 81%");
        header.css("width", "19%");

        spanMenu.show();

        titulo.animate({
            height: "show"
        }, "slow", "swing");

        logo.css("width", "25%");
        nav.css("align-items", "stretch");

        bot.innerHTML = `<i class="fa-solid fa-angle-left"></i>`;
        bot.classList.remove("right");
        bot.classList.add("left");
    }
}

function mostraDiv(abaAtiva) {
    for (const aba of document.querySelectorAll(".divs")) {
        aba.style.display = abaAtiva == aba.id ? "block" : "none";
    }
}
