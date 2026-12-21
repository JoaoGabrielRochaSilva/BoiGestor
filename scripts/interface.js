/* 
    Aqui ficam as funções que mexem com a interface (criação de elementos dinamicamente e animações)
*/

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

let filtroRebanho;

// Renderiza a tabela compartilhada por Painel e Animais com o filtro atual.
function mostrarTabelaRebanho(aba, filtro = null) {
    filtroRebanho = filtro;
    const animais = filtro ? Filtrar(bois, filtro) : bois;
    const divtab = montarTabela(
        1,
        `<h1>Animais Cadastrados</h1>
        <p>${animais.length} animais no rebanho</p>
        <button type="button" command="show-modal" commandfor="filterAnimais">
            <i class="fa-solid fa-filter"></i> Filtrar
        </button>`,
        animais
    );

    $("#Painel, #Animais").children(".divtable").remove();
    document.getElementById(aba).append(divtab);
    aparecerTabela(divtab, "#tableAnimais");
}

// Atualiza a aba após o cadastro, a edição ou a remoção de um animal.
async function atualizarTabela() {
    const [sessaoValida] = await Promise.all([carregarBois(), carregarResumoVacinacao()]);
    if (sessaoValida === false) return;

    const aba = QualAba();
    if (aba === "Painel") {
        montarResumoGeral();
        montarGraficos();
    }
    if (aba === "Painel" || aba === "Animais") mostrarTabelaRebanho(aba, filtroRebanho);
}

// Monta as contagens de aplicações e preserva o menu de edição do animal.
function montarTabelaAnimais(animais) {
    const tabela = document.createElement("table");
    tabela.id = "tableAnimais";
    tabela.innerHTML = `<thead><tr>
        <th>ID</th><th>NOME</th><th>RAÇA</th><th>TIPO</th><th>PESO</th>
        <th data-sortable="false">APLICAÇÕES POR STATUS</th>
    </tr></thead>`;
    const corpo = tabela.createTBody();
    const resumo = vacinacaoDados.obterResumo();

    for (const animal of animais) {
        const linha = corpo.insertRow();
        linha.dataset.boiId = animal.id;
        linha.insertCell().textContent = `#${animal.ID}`;

        const nome = document.createElement("button");
        nome.type = "button";
        nome.className = "link-vacinacao";
        nome.textContent = animal.nome;
        linha.insertCell().append(nome);
        linha.insertCell().textContent = animal.raca;

        const tipo = document.createElement("span");
        tipo.className = "span-cinza";
        tipo.textContent = animal.tipo;
        linha.insertCell().append(tipo);
        linha.insertCell().textContent = `${animal.peso} Kg`;

        const celula = linha.insertCell();
        if (!resumo) {
            celula.textContent = "Vacinação indisponível";
            continue;
        }

        const statusAnimal = resumo.porAnimal.get(animal.id);
        const contagens = document.createElement("div");
        contagens.className = "status-vacinacao-animal";
        for (const [status, estilo] of Object.entries(vacinacaoDados.status)) {
            const etiqueta = document.createElement("span");
            etiqueta.className = `status-vacinacao ${estilo.classe}`;
            etiqueta.textContent = `${status} (${statusAnimal?.[status] ?? 0})`;
            contagens.append(etiqueta);
        }
        celula.append(contagens);
    }

    return tabela;
}

// Insere os dados do Relatório como texto e mantém os indicadores de desempenho.
function montarTabelaRelatorio(animais) {
    const tabela = document.createElement("table");
    tabela.id = "tableRelatorio";
    tabela.innerHTML = `<thead><tr>
        <th>NOME</th><th>ID</th><th>RAÇA</th><th>ALIMENTAÇÃO</th><th>PRODUÇÃO</th>
    </tr></thead>`;
    const corpo = tabela.createTBody();
    const cores = new Map([
        ["Acima do Normal", "span-verde"],
        ["Abaixo do Normal", "span-vermelho"]
    ]);

    for (const animal of animais) {
        const linha = corpo.insertRow();
        linha.insertCell().textContent = animal.nome;
        linha.insertCell().textContent = `#${animal.ID}`;
        linha.insertCell().textContent = animal.raca;
        for (const valor of [animal.alimentacao, animal.producao]) {
            const etiqueta = document.createElement("span");
            etiqueta.className = cores.get(valor) || "span-cinza";
            etiqueta.textContent = valor || "—";
            linha.insertCell().append(etiqueta);
        }
    }

    return tabela;
}

// Monta diferentes tipos de tabela
function montarTabela(tipo, htmlheader, bois) {
    let divTable = document.createElement("div"); // Cria a div que vai receber a tabela
    let header = document.createElement("div"); // Cria a div que vai receber o header e a tabela
    header.innerHTML = htmlheader;

    // Tabela Painel e Animais
    if (tipo == 1) {
        divTable.append(montarTabelaAnimais(bois));
        // A biblioteca recria as linhas ao ordenar ou paginar a tabela.
        divTable.addEventListener("click", evento => {
            const linha = evento.target.closest("tr[data-boi-id]");
            if (linha) EditaRemove(linha.dataset.boiId, evento);
        });
    } else if (tipo == 2) {
        divTable.append(montarTabelaRelatorio(bois));
    }

    header.appendChild(divTable);
    header.setAttribute("class", "divtable");
    return header;
}

//Retorna a aba amostra
function QualAba() {
    const abas = document.querySelectorAll(".divs");
    for (const aba of abas) {
        if (aba.style.display == "block")
            return aba.id;
    }
}

//Aplica o filtro na tabela
function aplicarFiltro() {
    const Aba = QualAba();
    if (Aba == "Vacinação") {
        vacinacaoInterface.aplicarFiltro();
        return;
    }

    if (Aba === "Painel" || Aba === "Animais") {
        mostrarTabelaRebanho(Aba, lerFiltroAnimais());
    } else if (Aba === "Relatório") {
        const divtab = montarTabela(2, `<h1>Relatório de Desempenho</h1><p>Alimentação e produção do rebanho</p> <button type="button" command="show-modal" commandfor="filterAnimais"><i class="fa-solid fa-filter"></i> Filtrar </button>`, Filtrar());
        $("#Relatório").children(".divtable").remove();
        $("#Relatório").append(divtab);
        aparecerTabela(divtab, "#tableRelatorio");
    }
}

//Limpa os filtros na tabela
function limparFiltro() {
    //Limpa os inputs do filtro
    document.querySelector("#nomeFiltroAnimais").value = "";
    document.querySelector("#idFiltroAnimais").value = "";
    document.querySelector("#racaFiltroAnimais").value = "";
    document.querySelector("#tipoFiltroAnimais").value = "";
    document.querySelector("#pesoFiltroAnimais").value = "";
    document.querySelector("#statusVacina").value = "Todos";
    document.querySelector("#statusProducao").value = "Todos";
    document.querySelector("#statusAlimentacao").value = "Todos";

    aplicarFiltro();
}

//Mostra um conjunto de divs em efeito casacata
function mostraDivAtrasado(divs, intervalo) {
    divs.forEach((div, indice)=> {
        setTimeout(() => {
            aparecerAnimado(div);
        }, indice * intervalo);   
    });   
}

// Resumo Geral do Painel
function montarResumoGeral() {
    let divResumo = document.getElementById("visaoGeral");
    divResumo.innerHTML = ""; // Limpa a div do resumo para sempre atualizar os dados

    // Cria a div que contem a quantidade total de animais no rebanho
    let divTotal = document.createElement("div");
    divTotal.innerHTML = `<p>Total de Animais <span style="color: #27684A; background-color: #E9F0ED"><i class="fa-solid fa-cow"></i> </span></p> <h1>${bois.length}</h1>`;

    // Cria a div contendo o peso médio do rebanho
    let divPeso = document.createElement("div");
    divPeso.innerHTML = `<p>Peso Médio <span style="color: #493204; background-color: #FCEFD5"><i class="fa-solid fa-arrow-trend-up"></i> </span></p> <h1>${calcPesoMédio()} Kg</h1>`;

    // Cria a div contendo a quantidade de vacinas em dia do rebanho
    let divVacina = document.createElement("div");
    divVacina.innerHTML = `<p>Vacinas em Dia <span style="color: #38A961; background-color: #E9F6EE"><i class="fa-solid fa-syringe"></i></span></p> <h1>${contVacinacao("Em dia") ?? "—"}</h1>`

    // Cria a div contendo a quantidade de alertas
    let divAlertas = document.createElement("div");
    divAlertas.innerHTML = `<p>Alertas <span style="color: #F59F0A; background-color: #FDECCE"><i class="fa-solid fa-triangle-exclamation"></i></span></p> <h1>${contVacinaAlerta() ?? "—"}</h1>`

    //Coloca a classe card-resumo nas divs para agrupar elas
    divTotal.setAttribute("class", "card-resumo");
    divPeso.setAttribute("class", "card-resumo");
    divVacina.setAttribute("class", "card-resumo");
    divAlertas.setAttribute("class", "card-resumo");

    // Adiciona as divs acima na visão geral do painel
    divResumo.appendChild(divTotal);
    divResumo.appendChild(divPeso);
    divResumo.appendChild(divVacina);
    divResumo.appendChild(divAlertas);

    //Pega todas os cards
    const divs = document.querySelectorAll(".card-resumo");
    //Mostra os cards em efeito cascata
    mostraDivAtrasado(divs, 200);
}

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

// Faz uma div aparecer de forma animada
function aparecerAnimado(div) {
    $(div).css({
        display: "none",
        opacity: 0,
        position: "relative",
        top: "20px"
    }).animate({
        height: "show",
        opacity: 1,
        top: 0
    }, 300, "linear");
}

//Personaliza a tabela com a biblioteca e depois faz ela aparecer
let dataTable = null;
function aparecerTabela(divTab, idTable) {
    if (dataTable)
        dataTable.destroy();

    aparecerAnimadoTabela(divTab);
    dataTable = criarTabelaPaginada(document.querySelector(idTable));
}

// Compartilha a paginação usada em Animais com as tabelas das outras abas.
function criarTabelaPaginada(tabela) {
    return new simpleDatatables.DataTable(tabela, {
        searchable: false,
        sortable: true,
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

// Faz uma tabela aparecer de forma animada
function aparecerAnimadoTabela(table) {
    $(table).css({
        opacity: 0,
        position: "relative",
        top: "10px"
    }).animate({
        opacity: 1,
        top: 0
    }, 200, "linear");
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

// Publica conteúdo de usuários e da API sem interpretá-lo como marcação.
function notificarTexto(titulo, texto, tipo, dialog) {
    const conteudo = document.createDocumentFragment();
    const cabecalho = document.createElement("h1");
    cabecalho.textContent = titulo;
    conteudo.append(cabecalho);

    if (texto) {
        const descricao = document.createElement("p");
        descricao.textContent = texto;
        conteudo.append(descricao);
    }

    mostraMensagem(conteudo, tipo, dialog);
}

// Mostra uma mensagem de sucesso ou erro do formulário
let temporizadorMensagem;
function mostraMensagem(conteudo, tipo, dialog) {
    let mensagem = $(".mensagem");
    const elementoMensagem = mensagem[0];
    const destino = dialog?.open ? dialog : elementoMensagem.closest("main");

    clearTimeout(temporizadorMensagem);

    // Coloca a notificação acima do dialog ativo e permite anunciar seu conteúdo dentro dele.
    if (elementoMensagem.matches(":popover-open")) elementoMensagem.hidePopover();
    if (elementoMensagem.parentElement !== destino) destino.append(elementoMensagem);
    elementoMensagem.replaceChildren(conteudo);

    mensagem.removeClass(
        "mensagem-branca mensagem-vermelha mensagemAtiva mensagemDesativa"
    );

    if (tipo == 1) {
        mensagem.addClass("mensagem-branca");
    } else if (tipo == 2) {
        mensagem.addClass("mensagem-vermelha");
    }

    elementoMensagem.showPopover();
    mensagem.addClass("mensagemAtiva");

    temporizadorMensagem = setTimeout(() => {
        mensagem.removeClass("mensagemAtiva");
        mensagem.addClass("mensagemDesativa");

        temporizadorMensagem = setTimeout(() => {
            mensagem.removeClass("mensagemDesativa");
            elementoMensagem.hidePopover();
        }, 400);

    }, 5000);
}

//Edita ou Remove? Faz aparecer o menu de opções
let animalSelecionado = null; //Animal selecionado para manipulação
function EditaRemove(id, event) {
    animalSelecionado = bois.find(boi => boi.id === id);
    if (!animalSelecionado) return;

    const origem = event.target.getBoundingClientRect();
    const menu = document.getElementById("menu-EditaRemove");
    menu.style.left = (event.detail ? event.pageX : origem.left + window.scrollX) + "px";
    menu.style.top = (event.detail ? event.pageY : origem.bottom + window.scrollY) + "px";

    menu.classList.remove("oculto");

    event.stopPropagation();


    document.addEventListener("click", () => menu.classList.add("oculto"), { once: true });
}

//Preenche o formulário de edição com os dados do boi selecionado
function editarTela() {
    document.getElementById("nomeEdite").value = animalSelecionado.nome;
    document.getElementById("idEdite").value = animalSelecionado.ID;
    document.getElementById("raçaEdite").value = animalSelecionado.raca;
    document.getElementById("tipoEdite").value = animalSelecionado.tipo;
    document.getElementById("pesoEdite").value = animalSelecionado.peso;
    document.getElementById("alimentacaoEdite").value = animalSelecionado.alimentacao;
    document.getElementById("producaoEdite").value = animalSelecionado.producao;
}

//Graficos armazenados
 const graficos = {
        vacina: null,
        raca: null,
        tipo: null,
        producao: null,
        peso: null,
        producaoR: null,
        alimentacaoR: null,
        linhaTempo: null
    };
    
//Destruir graficos criados
function DestruirGrafico(grafico) {
    if (grafico)
        grafico.destroy();
}

// Funcionalidade Linha do Tempo
async function linhaDoTempo() {
    if (!animalSelecionado) return;

    const divHistorico = document.getElementById("conteudoLinhaDoTempo");

    if (!divHistorico) {
        console.error("Elemento conteudoLinhaDoTempo não encontrado.");
        return;
    }

    divHistorico.innerHTML = "<p>Carregando linha do tempo...</p>";

    // Limpa o gráfico anterior
    const canvasGrafico = document.getElementById("graficoLinhaTempo");
    const chartExistente = Chart.getChart(canvasGrafico);

    if (chartExistente) {
        chartExistente.destroy();
    }

    if (window.graficoLinhaTempoInstancia) {
        window.graficoLinhaTempoInstancia.destroy();
        window.graficoLinhaTempoInstancia = null;
    }

    try {
        // Busca os dados no arquivo de dados
        const historico = await buscarHistoricoAnimal(animalSelecionado.id);

        if (historico.length === 0) {
            divHistorico.innerHTML =
                "<p>Nenhuma alteração registrada para este animal.</p>";
            return;
        }

        const lista = document.createElement("ul");
        lista.className = "lista-historico";

        for (const registro of historico) {
            const item = document.createElement("li");
            const data = document.createElement("span");
            data.className = "historico-data";
            data.textContent = formatarDataHistorico(registro, true);

            const descricao = document.createElement("span");
            descricao.className = "historico-descricao";
            descricao.textContent = registro.tipo_registro === "manual"
                ? "Pesagem registrada."
                : "Dados do animal foram editados.";

            item.append(data, descricao);
            lista.append(item);
        }

        divHistorico.replaceChildren(lista);

        // Renderiza o gráfico
        renderizarGraficoLinhaTempo([...historico].reverse());

    } catch (error) {
        console.error("Erro ao carregar histórico:", error);

        divHistorico.innerHTML =
            "<p>Ocorreu um erro ao carregar a linha do tempo.</p>";
    }
}

// Exibe datas de calendário sem converter o fuso. Edições automáticas mantêm o horário local.
function formatarDataHistorico(registro, incluirHora = false) {
    const instante = new Date(registro.data_alteracao);
    if (Number.isNaN(instante.getTime())) return "—";

    const iso = instante.toISOString();
    const diaLegado = registro.tipo_registro === "manual" && iso.endsWith("T00:00:00.000Z")
        ? iso.slice(0, 10)
        : null;
    const dia = registro.data_registro || diaLegado;
    if (dia) return dia.split("-").reverse().join("/");

    return incluirHora ? instante.toLocaleString("pt-BR") : instante.toLocaleDateString("pt-BR");
}

function renderizarGraficoLinhaTempo(historico) {
    const canvasGrafico = document.getElementById("graficoLinhaTempo");
    
    // Método infalível do Chart.js para pegar e destruir o gráfico existente no canvas
    let chartExistente = Chart.getChart(canvasGrafico);
    if (chartExistente) {
        chartExistente.destroy();
    }

    // Alternativa de segurança para limpar a instância global
    if (window.graficoLinhaTempoInstancia) {
        window.graficoLinhaTempoInstancia.destroy();
    }

    const labels = historico.map(registro => formatarDataHistorico(registro));
    
    const dados = historico.map(reg => {
        return reg.peso ? reg.peso : (reg.dados_novos && reg.dados_novos.peso ? reg.dados_novos.peso : 0);
    });

    // Salva a nova instância na variável global
    window.graficoLinhaTempoInstancia = new Chart(canvasGrafico, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Evolução de Peso (Kg)',
                data: dados,
                borderColor: '#10B981',
                backgroundColor: 'rgba(16, 185, 129, 0.2)',
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointBackgroundColor: '#27684A',
                pointRadius: 5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top' },
                title: { display: false }
            },
            scales: {
                y: {
                    beginAtZero: false,
                    grid: { color: "#ECECEC" }
                },
                x: {
                    grid: { display: false }
                }
            }
        }
    });
}

//Monta os graficos dinamicamente no dashboard
function montarGraficos() {

    const vacina = document.getElementById("graficoVacina");
    const producao = document.getElementById("graficoProducao");
    const raca = document.getElementById("graficoRaca");
    const tipo = document.getElementById("graficoTipo");

    DestruirGrafico(graficos.vacina);

    graficos.vacina = new Chart(vacina, {
        type: "doughnut",

        data: {
            labels: Object.keys(vacinacaoDados.status),
            datasets: [{
                data: Object.keys(vacinacaoDados.status).map(status => contVacinacao(status)),
                backgroundColor: Object.values(vacinacaoDados.status).map(estilo => estilo.corGrafico),
                borderWidth: 1
            }]
        },

        options: {
            cutout: "60%",
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Vacinação do Rebanho",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                legend: {
                    position: "bottom",

                    labels: {
                        padding: 20,
                        font: {
                            size: 12
                        },

                        usePointStyle: true,
                        pointStyle: "circle"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.label}: ${value} (${percentage}%)`;
                        }
                    }

                },
        
            },
            animation: {
                animateRotate: true,
                animateScale: true,
                duration: 1200,
                easing: "easeOutQuart"
            }

        }
          
    });

    DestruirGrafico(graficos.producao);

    graficos.producao = new Chart(producao, {
        type: "doughnut",

        data: {
            labels: [
                "Acima do Normal",
                "Normal",
                "Abaixo do Normal"
            ],

            datasets: [{
                data: [contProducao("Acima do Normal"), contProducao("Normal"), contProducao("Abaixo do Normal")],

                backgroundColor: [
                    "#167ba38a",
                    "#f50bbb86",
                    "#dc26269a"
                ],

                borderColor: [
                    "#00b7ff",
                    "#ff00bf",
                    "#ff0000"
                ],

                borderWidth: 1
            }], 
        },

        options: {
            cutout: "60%",
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Produção do Rebanho",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                legend: {
                    position: "bottom",

                    labels: {
                        padding: 20,
                        font: {
                            size: 12
                        },

                        usePointStyle: true,
                        pointStyle: "circle"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.label}: ${value} (${percentage}%)`;
                        }
                    }

                }
            },
            animation: {
                animateRotate: true,
                animateScale: true,
                duration: 1200,
                delay: 300,
                easing: "easeOutQuart"
            }
            
        }
  
    });

    const contraca = contarPorCampo("raca");

    DestruirGrafico(graficos.raca);

    graficos.raca = new Chart(raca, {
        type: "bar",

        data: {
            labels: Object.keys(contraca),

            datasets: [{
                label: "Quantidade",
                
                data: Object.values(contraca),

                 backgroundColor: [
                    "#2563EB",
                    "#10B981",
                    "#F59E0B",
                    "#EF4444",
                    "#8B5CF6",
                ],

                 borderRadius: 12
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Quantidade de Raças",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.dataset.label}: ${value} (${percentage}%)`;
                        }
                    }

                }
            },

            scales: {

                x: {
                    grid: {
                        display: false
                    }
                },

                y: {
                    grid: {
                        color: "#ECECEC"
                    }
                }

            },
            animation: {
                duration: 1200,
                delay: 450,
                easing: "easeOutQuart",

                delay(context) {
                    return context.dataIndex * 120;
                }
            }
        }
    });

    const conttipo = contarPorCampo("tipo");

    DestruirGrafico(graficos.tipo);

    graficos.tipo = new Chart(tipo, {
        type: "bar",

        data: {
            labels: Object.keys(conttipo),

            datasets: [{
                label: "Quantidade",
                
                data: Object.values(conttipo),

                backgroundColor: [
                    "#2563EB",
                    "#10B981",
                    "#F59E0B",
                    "#EF4444",
                    "#8B5CF6",
                ],

                borderRadius: 12
            }]
        },

        options: {
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Quantidade de Tipos",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.dataset.label}: ${value} (${percentage}%)`;
                        }
                    }

                }
                
            },

            scales: {

                x: {
                    grid: {
                        display: false
                    }
                },

                y: {
                    grid: {
                        color: "#ECECEC"
                    }
                }

            },
            animation: {
                duration: 1200,
                delay: 600,
                easing: "easeOutQuart",

                delay(context) {
                    return context.dataIndex * 120;
                }
            }
        }
    });

}

//Monta os graficos dinamicamente na aba relatório
function montarGraficosRelatorio() {
    const producao = document.getElementById("producaoR");
    const alimentacao = document.getElementById("alimentacaoR");

    DestruirGrafico(graficos.producaoR);

    graficos.producaoR = new Chart(producao, {
        type: "doughnut",

        data: {
            labels: [
                "Acima do Normal",
                "Normal",
                "Abaixo do Normal"
            ],

            datasets: [{
                data: [contProducao("Acima do Normal"), contProducao("Normal"), contProducao("Abaixo do Normal")],

                backgroundColor: [
                    "#16a34aa8",
                    "#f59f0ba1",
                    "#dc2626a6"
                ],

                borderColor: [
                    "#00ff5e",
                    "#ff6f00",
                    "#ff0000"
                ],

                borderWidth: 1
            }], 
        },

        options: {
            cutout: "60%",
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Produção do Rebanho",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                legend: {
                    position: "bottom",

                    labels: {
                        padding: 20,
                        font: {
                            size: 12
                        },

                        usePointStyle: true,
                        pointStyle: "circle"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.label}: ${value} (${percentage}%)`;
                        }
                    }

                }
            },
            animation: {
                animateRotate: true,
                animateScale: true,
                duration: 1200,
                delay: 300,
                easing: "easeOutQuart"
            }
            
        }
  
    });

    DestruirGrafico(graficos.alimentacaoR);

    graficos.alimentacaoR = new Chart(alimentacao, {
        type: "doughnut",

        data: {
            labels: [
                "Acima do Normal",
                "Normal",
                "Abaixo do Normal"
            ],

            datasets: [{
                data: [contAlimentacao("Acima do Normal"), contAlimentacao("Normal"), contAlimentacao("Abaixo do Normal")],

                backgroundColor: [
                    "#37a316b2",
                    "#f5690ba9",
                    "#d626dc9c"
                ],

                borderColor: [
                    "#3cff00",
                    "#ff6600",
                    "#f700ff"
                ],

                borderWidth: 1
            }], 
        },

        options: {
            cutout: "60%",
            responsive: true,
            maintainAspectRatio: false,
            resizeDelay: 200,
            plugins: {
                title: {
                    display: true,
                    text: "Alimentação do Rebanho",
                    font: {
                        size: 20,
                        weight: "bold"
                    }
                },

                legend: {
                    position: "bottom",

                    labels: {
                        padding: 20,
                        font: {
                            size: 12
                        },

                        usePointStyle: true,
                        pointStyle: "circle"
                    }
                },

                tooltip: {

                    backgroundColor: "#1F2937",

                    titleFont: {
                        size: 15
                    },

                    bodyFont: {
                        size: 14
                    },

                    callbacks: {
                        label: function(context) {
                            const total = context.dataset.data.reduce((a, b) => a + b, 0);
                            const value = context.raw;
                            const percentage = ((value / total) * 100).toFixed(1);
                            return `${context.label}: ${value} (${percentage}%)`;
                        }
                    }

                }
            },
            animation: {
                animateRotate: true,
                animateScale: true,
                duration: 1200,
                delay: 300,
                easing: "easeOutQuart"
            }
            
        }
  
    });
}

// Atualiza as tabelas e os totais se o sistema ficar aberto durante a virada do dia.
function acompanharDataVacinacao() {
    let dataExibida = vacinacaoDados.hoje();

    function atualizar() {
        const hoje = vacinacaoDados.hoje();
        if (hoje === dataExibida) return;
        dataExibida = hoje;

        const aba = QualAba();
        if (aba === "Painel") {
            montarResumoGeral();
            montarGraficos();
        }
        if (aba === "Painel" || aba === "Animais") mostrarTabelaRebanho(aba, filtroRebanho);
    }

    document.addEventListener("visibilitychange", atualizar);
    setInterval(atualizar, 30000);
}

async function iniciarSistema() {
    const [sessaoValida] = await Promise.all([carregarBois(), carregarResumoVacinacao()]);
    if (sessaoValida === false) return;

    clicou("Painel");
    acompanharDataVacinacao();

    const nav = document.getElementById('menu-hamburguer');
    const btn = document.getElementById('btnHamburguer');

    nav.addEventListener('toggle', (event) => {
        if (event.newState === 'open') {
            btn.classList.add('aberto');
        } else {
            btn.classList.remove('aberto');
        }
    });

    const menuBtns = document.querySelectorAll(".menu-btn");
    menuBtns.forEach(botao => {
        botao.addEventListener("click", ()=> {
            menuBtns.forEach(b => b.classList.remove("ativo"));
            botao.classList.add("ativo");
        });
    });

    const menuHamburguerBtns = document.querySelectorAll(".btn-menuHamburguer");
    menuHamburguerBtns.forEach(botao => {
        botao.addEventListener("click", ()=> {
            menuHamburguerBtns.forEach(b => b.classList.remove("ativo"));
            botao.classList.add("ativo");
        })
    });
    
    redimensionarMenu();
}
