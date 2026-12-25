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


let resizeTimeout;
//Debounce
window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(redimensionarMenu, 250);
});

//Função que sincroniza a opção selecionada dos menus
function sincronizarMenus() {
    const menuBtns = document.querySelectorAll(".menu-btn");
    const menuHamburguerBtns = document.querySelectorAll(".btn-menuHamburguer");
    const aba = QualAba();

    menuBtns.forEach(botao => {
        botao.classList.remove("ativo");
    });

    menuHamburguerBtns.forEach(botao =>{
        botao.classList.remove("ativo");
    });

    if (aba == "Estatistica") {
        menuBtns[0].classList.add("ativo");
        menuHamburguerBtns[0].classList.add("ativo");
    }   else if (aba == "Painel") {
        menuBtns[1].classList.add("ativo");
        menuHamburguerBtns[1].classList.add("ativo");
    } else if (aba == "Animais") {
        menuBtns[2].classList.add("ativo");
        menuHamburguerBtns[2].classList.add("ativo");
    } else if (aba == "Relatório") {
        menuBtns[3].classList.add("ativo");
        menuHamburguerBtns[3].classList.add("ativo");
    } else if (aba == "Vacinação") {
        menuBtns[4].classList.add("ativo");
        menuHamburguerBtns[4].classList.add("ativo");
    }


}

// Redimensiona o Menu para melhor responsividade
function redimensionarMenu() {
    // Essa função mexe no menu lateral, que só existe no index.html.
    // Em páginas sem esse menu (ex: Login/login.html), não faz nada.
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

    //Fecha o menu hamburguer caso a largura da janela aumente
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

//Aplica o filtro na tabela

// Função que encolhe ou alonga o menu
function encolherMenu(bot) {
    // Elementos que serão modificados
    let header = $("header");
    let logo = $("#cabeçalho > img");
    let body = $("body");
    let titulo = $("#titulo");
    let spanMenu = $(".span-menu");
    let nav = $("header > nav");

    // Encolher menu
    if (bot.classList[0] == `left`) {
        body.css("grid-template-columns", "5% 95%");
        header.css("width", "5%");

        spanMenu.hide(); // Esconde as palavras do menu
        titulo.hide(); // Esconde o titulo
        logo.css("width", "100%");
        nav.css("align-items", "center");

        // Troca o simbolo da seta para direita
        bot.innerHTML = `<i class="fa-solid fa-angle-right"></i>`;
        bot.classList.remove("left");
        bot.classList.add("right");
    } else if (bot.classList[0] == `right`) { // Alongar Menu
        body.css("grid-template-columns", "19% 81%");
        header.css("width", "19%");

        spanMenu.show(); // Mostra as palavras

        // Mostra o titulo com uma animação
        titulo.animate({
            height: "show"
        }, "slow", "swing");

        logo.css("width", "25%");
        nav.css("align-items", "stretch");

        // Troca o simbolo da seta para esquerda
        bot.innerHTML = `<i class="fa-solid fa-angle-left"></i>`
        bot.classList.remove("right");
        bot.classList.add("left");
    }
}

// Mostra a div correta
function mostraDiv(botao) {
    let divs = document.querySelectorAll(".divs");

    //Mostrar a div correspondente
    for(let i=0; i < divs.length; i++) {
        if(botao == divs[i].id) {
            divs[i].style.display = "block";
        } else {
            divs[i].style.display = "none";
        }
    }
}
