/* Listagem do rebanho, seleção do animal e histórico de pesagens. */

// Cada aba compartilha o diálogo, mas só guarda valores confirmados em Aplicar.
const filtrosPorAba = new Map();

function abrirFiltroAnimais() {
    const form = document.getElementById("formFiltroAnimais");
    form.reset();
    for (const [campo, valor] of Object.entries(filtrosPorAba.get(QualAba()) ?? {})) {
        form.elements.namedItem(campo).value = valor;
    }
    form.elements.statusVacina.disabled = !vacinacaoDados.obterResumo();
    form.closest("dialog").showModal();
}

function atualizarAvisoVacinacao(aba) {
    const disponivel = Boolean(vacinacaoDados.obterResumo());
    document.getElementById("avisoResumoVacinacao").hidden =
        disponivel || (aba !== "Painel" && aba !== "Animais");
}

async function tentarResumoVacinacao() {
    const botao = document.getElementById("recarregarResumoVacinacao");
    const restaurar = iniciarAcaoBotao(botao, "Atualizando…");
    try {
        await carregarResumoVacinacao();
        atualizarExibicaoRebanho();
    } finally {
        restaurar();
    }
}

// A ordem dos indicadores pode variar conforme os dados retornados pela API.
function exibirCardsResumo(container, cards) {
    cards.forEach((card, indice) => {
        card.classList.add("card-resumo");
        card.style.setProperty("--indice-card", indice);
    });
    container.replaceChildren(...cards);
}

// Renderiza a tabela compartilhada por Painel e Animais com o filtro atual.
function mostrarTabelaRebanho(aba) {
    const filtro = filtrosPorAba.get(aba);
    if (filtro && !vacinacaoDados.obterResumo()) filtro.statusVacina = "Todos";
    const animais = Filtrar(bois, filtro);
    const divtab = montarTabelaRebanho(animais);

    $("#Painel, #Animais").children(".divtable").remove();
    document.getElementById(aba).append(divtab);
    aparecerTabela("#tableAnimais");
}

let canalRebanho;
let leituraRebanho;
let rebanhoInvalidado = false;

// A tabela paginada e os gráficos só precisam ser recriados se os dados mudarem.
function estadoExibidoRebanho() {
    const resumo = vacinacaoDados.obterResumo();
    return JSON.stringify([bois, resumo?.totais, resumo && [...resumo.porAnimal]]);
}

// Compartilhe leituras simultâneas, mas uma gravação exige uma consulta posterior a ela.
async function revalidarRebanho(forcar = false, sincronizar = false) {
    if (!sessaoDaPaginaAtiva()) return false;
    if (leituraRebanho && !forcar) return leituraRebanho;
    const anterior = forcar ? null : estadoExibidoRebanho();
    // Vacinação já carrega o resumo ao atualizar as próprias tabelas.
    const atualizarVacinas = sincronizar && forcar && QualAba() === "Vacinação";
    const leitura = consultarRebanho();
    leituraRebanho = leitura;
    try {
        return await leitura;
    } finally {
        if (leituraRebanho === leitura) leituraRebanho = null;
    }

    async function consultarRebanho() {
        let animais;
        try {
            [animais] = await Promise.all([
                carregarBois(), atualizarVacinas ? null : carregarResumoVacinacao()
            ]);
        } catch (erro) {
            if (leitura === leituraRebanho && sessaoDaPaginaAtiva() && erro.status !== 401) {
                notificarTexto("Erro ao carregar o rebanho", erro.message, "erro", document.querySelector("dialog[open]"));
            }
            return false;
        }
        if (leitura !== leituraRebanho || !sessaoDaPaginaAtiva()) return false;

        // A seleção e a revisão pertencem à ficha aberta, mesmo quando a tabela muda.
        bois = animais;
        // Uma pesagem retroativa pode alterar as metas sem mudar o peso atual.
        if (forcar || anterior !== estadoExibidoRebanho()) {
            atualizarExibicaoRebanho();
            if (sincronizar) sincronizarModulo();
        }
        return true;
    }
}

// Uma ficha aberta mantém os valores e a revisão que o usuário recebeu ao abrir.
let moduloPendente;
function sincronizarModulo() {
    const aba = QualAba();
    if (!["Genética", "Relatório", "Vacinação"].includes(aba)) return;
    if (document.querySelector("dialog[open]")) {
        moduloPendente = aba;
        return;
    }
    moduloPendente = null;
    if (aba === "Genética") geneticaInterface.abrir({ manterBusca: true });
    if (aba === "Relatório") relatorioInterface.revalidar();
    if (aba === "Vacinação") vacinacaoInterface.revalidar();
}

// O canal transporta apenas a invalidação. Cada aba consulta a API com a própria sessão.
function avisarAlteracao(origem = "rebanho") {
    if (sessaoDaPaginaAtiva()) canalRebanho?.postMessage(origem);
}

function acompanharRebanho() {
    document.addEventListener("close", () => {
        if (!moduloPendente || document.querySelector("dialog[open]")) return;
        const pendente = moduloPendente;
        moduloPendente = null;
        if (sessaoDaPaginaAtiva() && QualAba() === pendente) sincronizarModulo();
    }, true);

    function retomar() {
        if (document.hidden || !Array.isArray(bois)) return;
        revalidarRebanho(rebanhoInvalidado, true);
        rebanhoInvalidado = false;
    }
    document.addEventListener("visibilitychange", retomar);
    window.addEventListener("focus", retomar);
    window.addEventListener("pageshow", evento => {
        if (evento.persisted) retomar();
    });
    if ("BroadcastChannel" in window) {
        canalRebanho = new BroadcastChannel("boigestor-rebanho");
        canalRebanho.onmessage = ({ data }) => {
            if (data === "vacinacao" && ["Genética", "Relatório"].includes(QualAba())) return;
            rebanhoInvalidado = true;
            retomar();
        };
    }
}

async function atualizarTabela() {
    // Avise mesmo se a releitura local falhar. Nenhum dado de conta circula pelo canal.
    avisarAlteracao();
    if (!await revalidarRebanho(true)) return false;
    if (QualAba() === "Genética") await geneticaInterface.abrir();
    return true;
}

function atualizarExibicaoRebanho() {
    const aba = QualAba();
    atualizarAvisoVacinacao(aba);
    if (aba === "Painel") {
        montarResumoGeral();
        montarGraficos();
    }
    if (aba === "Painel" || aba === "Animais") mostrarTabelaRebanho(aba);
    if (aba === "Animais") arquivadosInterface.atualizar();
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
        nome.setAttribute("aria-controls", "menu-EditaRemove");
        nome.setAttribute("aria-expanded", "false");
        nome.textContent = animal.nome;
        linha.insertCell().append(nome);
        linha.insertCell().textContent = racaExibida(animal);

        const tipo = document.createElement("span");
        tipo.className = "span-cinza";
        tipo.textContent = animal.tipo;
        linha.insertCell().append(tipo);
        const peso = linha.insertCell();
        peso.textContent = relatorioDados.medida(animal.peso, "kg");
        peso.dataset.order = animal.peso;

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
        <button type="button" aria-haspopup="dialog">
            <i class="fa-solid fa-filter"></i> Filtrar
        </button>`;
    secao.querySelector("button").addEventListener("click", abrirFiltroAnimais);
    const total = bois.length === 1 ? "1 animal" : `${bois.length} animais`;
    secao.querySelector("p").textContent = animais.length === bois.length
        ? total + " no rebanho" : `Exibindo ${animais.length} de ${total}`;

    conteudo.append(montarTabelaAnimais(animais));
    // A biblioteca recria as linhas ao ordenar ou paginar a tabela.
    conteudo.addEventListener("click", evento => {
        const linha = evento.target.closest("tr[data-boi-id]");
        if (linha) abrirMenuAnimal(linha, evento);
    });

    secao.append(conteudo);
    secao.className = "divtable";
    return secao;
}

function aplicarFiltro() {
    const form = document.getElementById("formFiltroAnimais");
    if (!validarFormulario(form)) return;
    const aba = QualAba();
    filtrosPorAba.set(aba, { statusVacina: "Todos", ...Object.fromEntries(new FormData(form)) });
    form.closest("dialog").close();
    if (aba === "Vacinação") vacinacaoInterface.aplicarFiltro();
    else mostrarTabelaRebanho(aba);
}

function limparFiltro() {
    document.getElementById("formFiltroAnimais").reset();
    aplicarFiltro();
}

let animalSelecionado = null;

function abrirMenuAnimal(linha, evento) {
    animalSelecionado = bois.find(boi => boi.id === linha.dataset.boiId);
    if (!animalSelecionado) return;

    const nome = linha.querySelector("button.link-vacinacao");
    const menu = document.getElementById("menu-EditaRemove");
    nome.focus({ preventScroll: true });
    abrirMenuRegistro(menu, evento);
    nome.setAttribute("aria-expanded", "true");
    menu.addEventListener("beforetoggle", () => nome.setAttribute("aria-expanded", "false"), { once: true });
}

function fecharMenuAnimal() {
    const menu = document.getElementById("menu-EditaRemove");
    if (menu.matches(":popover-open")) menu.hidePopover();
}

let pesoEmEdicao;
let consultaEdicao;

async function editarTela() {
    const animal = animalSelecionado;
    if (!animal) return;

    // Ignore a resposta anterior se outra ficha for aberta durante a busca da pesagem.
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
    campoTipo.querySelector("[data-tipo-legado]")?.remove();
    if (![...campoTipo.options].some(opcao => opcao.value === animal.tipo)) {
        const opcao = new Option(animal.tipo, animal.tipo);
        opcao.dataset.tipoLegado = "";
        campoTipo.add(opcao);
    }
    campoTipo.value = animal.tipo;
    document.getElementById("acompanharReproducaoEdite").checked = animal.acompanhar_reproducao === true;
    atualizarCampoReproducao("Edite");
    geneticaInterface.prepararFicha(dialog, animal);
    campoPeso.value = "";
    orientacaoPeso.textContent = "";
    campoPeso.disabled = true;
    botao.disabled = true;

    try {
        const historico = await buscarHistoricoAnimal(animal.id);
        if (consultaEdicao !== consulta) return;
        const ultima = historico.find(registro => Number.isFinite(registro.peso_pesagem));
        const peso = ultima?.peso_pesagem ?? Number(animal.peso);
        pesoEmEdicao = { animalId: animal.id, pesagemId: ultima?.id ?? null, revisao: ultima?.revisao ?? 0, peso };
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

// Cada abertura cancela a consulta anterior para evitar misturar históricos.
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
            } else if (registro.tipo_registro === "retorno") {
                const saida = registro.arquivadoEm && new Date(registro.arquivadoEm).toLocaleDateString("pt-BR");
                const motivo = arquivadosDados.motivos[registro.motivoSaida];
                const anterior = String(registro.IDAnterior) !== registro.ID && registro.IDAnterior != null
                    ? "ID anterior #" + registro.IDAnterior : "";
                descricao.textContent = ["Retorno ao rebanho", saida && "Saída em " + saida, motivo, anterior]
                    .filter(Boolean).join(" · ");
            } else if (registro.pesagem_removida) {
                descricao.textContent = "Pesagem removida. Demais dados do registro preservados.";
            } else {
                descricao.textContent = "Dados do animal foram editados.";
            }

            item.append(data, descricao);
            if (Number.isFinite(registro.peso_pesagem)) {
                const acoes = document.createElement("div");
                acoes.className = "acoes-historico";
                acoes.append(
                    botaoHistorico("Editar", "pen", () => abrirEdicaoPesagem(registro)),
                    botaoHistorico("Excluir", "trash-can", () => excluirPesagem(animalId, registro), true)
                );
                item.append(acoes);
            }
            lista.append(item);
        }

        divHistorico.replaceChildren(lista);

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
            animation: animacaoGrafico(),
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

        atualizarExibicaoRebanho();
    }

    document.addEventListener("visibilitychange", atualizar);
    setInterval(atualizar, 30000);
}

function iniciarSistema() {
    arquivadosInterface.iniciar();
    acompanharRebanho();
    const menuAnimal = document.getElementById("menu-EditaRemove");
    menuAnimal.addEventListener("click", fecharMenuAnimal);
    menuAnimal.addEventListener("focusout", evento => {
        if (!menuAnimal.contains(evento.relatedTarget)) fecharMenuAnimal();
    });
    redimensionarMenu();
    const nav = document.getElementById('menu-hamburguer');
    const btn = document.getElementById('btnHamburguer');

    nav.addEventListener('toggle', (event) => {
        const aberto = event.newState === "open";
        btn.classList.toggle("aberto", aberto);
        btn.setAttribute("aria-expanded", String(aberto));
    });

    nav.addEventListener("click", evento => {
        if (evento.target.closest("button[data-aba]")) nav.hidePopover();
    });

    document.getElementById("recarregarResumoVacinacao").addEventListener("click", tentarResumoVacinacao);
    document.getElementById("recarregarRebanho").addEventListener("click", carregarPainelInicial);
    carregarPainelInicial();
}

// Uma nova tentativa não deve repetir os eventos do menu nem o temporizador diário.
async function carregarPainelInicial() {
    const aviso = document.getElementById("carregamentoInicial");
    const botao = document.getElementById("recarregarRebanho");
    botao.hidden = true;
    aviso.querySelector("span").textContent = "Carregando o rebanho…";
    try {
        // Uma gravação em outra aba durante a primeira leitura também invalida o resultado.
        rebanhoInvalidado = false;
        const [animais] = await Promise.all([carregarBois(), carregarResumoVacinacao()]);
        if (!sessaoDaPaginaAtiva()) return;
        if (rebanhoInvalidado) return carregarPainelInicial();
        bois = animais;
        clicou("Painel");
        acompanharDataVacinacao();
        aviso.hidden = true;
        document.querySelector("header").inert = false;
    } catch {
        mostraDiv(null);
        aviso.querySelector("span").textContent = "Não foi possível abrir o painel.";
        botao.hidden = false;
    }
}
