/* Listagem do rebanho, seleção do animal e histórico de pesagens. */

let filtroRebanho;

// Renderiza a tabela compartilhada por Painel e Animais com o filtro atual.
function mostrarTabelaRebanho(aba, filtro = null) {
    filtroRebanho = filtro;
    const animais = filtro ? Filtrar(bois, filtro) : bois;
    const divtab = montarTabelaRebanho(animais);

    $("#Painel, #Animais").children(".divtable").remove();
    document.getElementById(aba).append(divtab);
    aparecerTabela(divtab, "#tableAnimais");
}

// Atualiza a aba após o cadastro, a edição ou a remoção de um animal.
async function atualizarTabela() {
    const [sessaoValida] = await Promise.all([carregarBois(), carregarResumoVacinacao()]);
    if (sessaoValida !== true) return false;

    const aba = QualAba();
    if (aba === "Painel") {
        montarResumoGeral();
        montarGraficos();
    }
    if (aba === "Painel" || aba === "Animais") mostrarTabelaRebanho(aba, filtroRebanho);
    return true;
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

// Monta a tabela compartilhada pelo Painel e pela aba Animais.
function montarTabelaRebanho(animais) {
    const conteudo = document.createElement("div");
    const secao = document.createElement("div");
    secao.innerHTML = `<h1>Animais Cadastrados</h1>
        <p></p>
        <button type="button" command="show-modal" commandfor="filterAnimais">
            <i class="fa-solid fa-filter"></i> Filtrar
        </button>`;
    secao.querySelector("p").textContent = `${animais.length} animais no rebanho`;

    conteudo.append(montarTabelaAnimais(animais));
    // A biblioteca recria as linhas ao ordenar ou paginar a tabela.
    conteudo.addEventListener("click", evento => {
        const linha = evento.target.closest("tr[data-boi-id]");
        if (linha) EditaRemove(linha.dataset.boiId, evento);
    });

    secao.append(conteudo);
    secao.className = "divtable";
    return secao;
}

//Retorna a aba amostra
function aplicarFiltro() {
    if (!validarFormulario(document.getElementById("formFiltroAnimais"))) return;
    const Aba = QualAba();
    document.getElementById("filterAnimais").close();
    if (Aba == "Vacinação") {
        vacinacaoInterface.aplicarFiltro();
        return;
    }

    if (Aba === "Painel" || Aba === "Animais") {
        mostrarTabelaRebanho(Aba, lerFiltroAnimais());
    }
}

//Limpa os filtros na tabela
function limparFiltro() {
    document.querySelector("#filterAnimais form").reset();
    aplicarFiltro();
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

let pesoEmEdicao;
let consultaEdicao;

async function editarTela() {
    const animal = animalSelecionado;
    if (!animal) return;

    const consulta = Symbol();
    consultaEdicao = consulta;
    pesoEmEdicao = null;
    const dialog = document.getElementById("editarModal");
    const botao = document.getElementById("btnSalvarEdicao");
    const campoPeso = document.getElementById("pesoEdite");
    const orientacaoPeso = document.getElementById("orientacaoPesoEdite");
    const campoTipo = document.getElementById("tipoEdite");

    document.getElementById("nomeEdite").value = animal.nome;
    document.getElementById("idEdite").value = animal.ID;
    document.getElementById("raçaEdite").value = animal.raca;
    campoTipo.querySelector("[data-tipo-legado]")?.remove();
    if (![...campoTipo.options].some(opcao => opcao.value === animal.tipo)) {
        const opcao = new Option(animal.tipo, animal.tipo);
        opcao.dataset.tipoLegado = "";
        campoTipo.add(opcao);
    }
    campoTipo.value = animal.tipo;
    document.getElementById("acompanharReproducaoEdite").checked = animal.acompanhar_reproducao === true;
    atualizarCampoReproducao("Edite");
    campoPeso.value = "";
    orientacaoPeso.textContent = "";
    campoPeso.disabled = true;
    botao.disabled = true;

    try {
        const historico = await buscarHistoricoAnimal(animal.id);
        if (consultaEdicao !== consulta) return;
        const ultima = historico.find(registro => Number.isFinite(registro.peso_pesagem));
        const peso = ultima?.peso_pesagem ?? Number(animal.peso);
        pesoEmEdicao = { animalId: animal.id, pesagemId: ultima?.id ?? null, peso };
        campoPeso.value = peso;
        orientacaoPeso.textContent = ultima ? "Corrige a última pesagem e mantém a data."
            : "Atualiza o peso na ficha do animal.";
        campoPeso.disabled = false;
        botao.disabled = false;
    } catch (erro) {
        if (consultaEdicao === consulta && dialog.open) {
            notificarTexto("Erro ao carregar a última pesagem", erro.message, "erro", dialog);
        }
    }
}

//Graficos armazenados
let consultaLinhaDoTempo;

async function linhaDoTempo() {
    const animalId = animalSelecionado?.id;
    if (!animalId) return;

    consultaLinhaDoTempo?.abort();
    const controle = new AbortController();
    consultaLinhaDoTempo = controle;
    const dialog = document.getElementById("linhaDoTempo");
    const divHistorico = document.getElementById("conteudoLinhaDoTempo");
    const grafico = document.getElementById("graficosLinhaTempo");

    dialog.addEventListener("close", () => controle.abort(), { once: true, signal: controle.signal });
    const mensagem = document.createElement("p");
    mensagem.textContent = "Carregando linha do tempo…";
    divHistorico.replaceChildren(mensagem);

    window.graficoLinhaTempoInstancia?.destroy();
    window.graficoLinhaTempoInstancia = null;
    grafico.hidden = true;

    try {
        const historico = await buscarHistoricoAnimal(animalId, controle.signal);
        if (controle.signal.aborted || animalSelecionado?.id !== animalId) return;
        if (historico.length === 0) {
            mensagem.textContent = "Nenhuma alteração registrada para este animal.";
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
            if (Number.isFinite(registro.peso_pesagem)) {
                const peso = registro.peso_pesagem.toLocaleString("pt-BR") + " kg";
                const rotulo = registro.tipo_registro === "cadastro"
                    ? (registro.peso_corrigido_em ? "Peso inicial corrigido" : "Peso inicial do cadastro")
                    : (registro.peso_corrigido_em ? "Pesagem corrigida" : "Pesagem");
                descricao.textContent = rotulo + " · " + peso;
            } else {
                descricao.textContent = "Dados do animal foram editados.";
            }

            item.append(data, descricao);
            lista.append(item);
        }

        divHistorico.replaceChildren(lista);

        // Renderiza o gráfico
        const pesagens = historico.filter(registro => Number.isFinite(registro.peso_pesagem)).reverse();
        if (pesagens.length && typeof Chart === "function") {
            grafico.hidden = false;
            renderizarGraficoLinhaTempo(pesagens);
        }
    } catch (erro) {
        if (controle.signal.aborted || animalSelecionado?.id !== animalId) return;
        divHistorico.replaceChildren();
        notificarTexto("Erro ao carregar a linha do tempo", erro.message, "erro", dialog);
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
    
    const labels = historico.map(registro => formatarDataHistorico(registro));
    
    const dados = historico.map(registro => registro.peso_pesagem);

    // Salva a nova instância na variável global
    window.graficoLinhaTempoInstancia = new Chart(canvasGrafico, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [{
                label: 'Evolução de Peso (Kg)',
                data: dados,
                borderColor: corDoTema("grafico-verde"),
                backgroundColor: corDoTema("grafico-area-pesagem"),
                borderWidth: 2,
                fill: true,
                tension: 0.3,
                pointBackgroundColor: corDoTema("marca"),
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
                    grid: { color: corDoTema("grafico-grade") }
                },
                x: {
                    grid: { display: false }
                }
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
