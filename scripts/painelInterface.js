/* Indicadores e gráficos do painel geral. */

// O canvas usa o valor resolvido da variável CSS.
function corDoTema(nome) {
    return getComputedStyle(document.documentElement).getPropertyValue("--cor-" + nome).trim();
}

// Painel e Vacinação compartilham a animação em cascata dos indicadores.
function mostraDivAtrasado(divs, intervalo) {
    divs.forEach((div, indice) => {
        setTimeout(() => {
            aparecerAnimado(div);
        }, indice * intervalo);
    });
}

function montarResumoGeral() {
    const resumo = document.getElementById("visaoGeral");
    const indicadores = [
        ["Total de Animais", "rebanho", "fa-cow", bois.length],
        ["Peso Médio", "peso", "fa-arrow-trend-up", relatorioDados.medida(calcPesoMédio(), "kg", 1)],
        ["Vacinas em Dia", "vacina", "fa-syringe", contVacinacao("Em dia") ?? "—"],
        ["Alertas", "alerta", "fa-triangle-exclamation", contVacinaAlerta() ?? "—"]
    ];
    const cards = indicadores.map(([rotulo, classe, icone, valor]) => {
        const card = document.createElement("div");
        card.className = "card-resumo";
        const legenda = document.createElement("p");
        legenda.textContent = rotulo;
        const destaque = document.createElement("span");
        destaque.className = "icone-" + classe;
        const simbolo = document.createElement("i");
        simbolo.classList.add("fa-solid", icone);
        simbolo.setAttribute("aria-hidden", "true");
        destaque.append(simbolo);
        legenda.append(destaque);
        const total = document.createElement("h1");
        total.textContent = valor;
        card.append(legenda, total);
        return card;
    });
    resumo.replaceChildren(...cards);
    mostraDivAtrasado(cards, 200);
}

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

const graficos = {
    vacina: null,
    raca: null,
    tipo: null,
    metas: null
};

let consultaMetasPainel;

async function montarGraficoMetasPainel() {
    consultaMetasPainel?.abort();
    const controle = new AbortController();
    consultaMetasPainel = controle;
    const area = document.getElementById("areaGraficoMetasPainel");
    const mensagem = document.getElementById("mensagemMetasPainel");
    graficos.metas?.destroy();
    graficos.metas = null;
    area.hidden = true;
    mensagem.hidden = false;
    mensagem.textContent = "Carregando metas…";

    try {
        const { grupos } = await relatorioDados.metas(controle.signal);
        if (controle.signal.aborted || QualAba() !== "Painel") return;

        const categorias = [
            { campo: "metaAtingida", rotulo: "Meta atingida", cor: corDoTema("marca") },
            { campo: "abaixoDaMeta", rotulo: "Abaixo da meta", cor: corDoTema("grafico-abaixo-meta") },
            { campo: "semMeta", rotulo: "Sem meta", cor: corDoTema("grafico-sem-meta") },
            { campo: "dadosInsuficientes", rotulo: "Dados insuficientes", cor: corDoTema("grafico-dados-insuficientes") }
        ];
        if (!grupos.some(grupo => categorias.some(({ campo }) => grupo[campo] > 0))) {
            mensagem.textContent = "Nenhum animal com finalidade cadastrada.";
            return;
        }

        const nomes = grupos.map(grupo => relatorioDados.finalidades[grupo.finalidade].nome);
        const canvas = document.getElementById("graficoMetasPainel");
        const descricao = grupos.map((grupo, indice) => nomes[indice] + ". " +
            categorias.map(({ campo, rotulo }) => rotulo + " " + grupo[campo]).join(", "));
        canvas.setAttribute("aria-label", descricao.join(". "));
        mensagem.hidden = true;
        area.hidden = false;
        graficos.metas = new Chart(canvas, {
            type: "bar",
            data: {
                labels: nomes,
                datasets: categorias.map(({ campo, rotulo, cor }) => ({
                    label: rotulo,
                    data: grupos.map(grupo => grupo[campo]),
                    backgroundColor: cor,
                    maxBarThickness: 30
                }))
            },
            options: {
                indexAxis: "y",
                interaction: { mode: "index", axis: "y", intersect: false },
                maintainAspectRatio: false,
                animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                    ? false : { duration: 650, easing: "easeOutQuart" },
                scales: {
                    x: { stacked: true, beginAtZero: true, ticks: { precision: 0, maxTicksLimit: 6 } },
                    y: { stacked: true, grid: { display: false } }
                },
                plugins: {
                    legend: { position: "bottom", labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } }
                }
            }
        });
    } catch (erro) {
        if (controle.signal.aborted) return;
        area.hidden = true;
        mensagem.hidden = false;
        mensagem.textContent = "Metas indisponíveis.";
        notificarTexto("Erro ao carregar as metas do rebanho", erro.message, "erro");
    }
}

function opcoesGraficoPainel(titulo, obterRotulo) {
    return {
        responsive: true,
        maintainAspectRatio: false,
        resizeDelay: 200,
        plugins: {
            title: { display: true, text: titulo, font: { size: 20, weight: "bold" } },
            tooltip: {
                backgroundColor: corDoTema("grafico-tooltip"),
                titleFont: { size: 15 },
                bodyFont: { size: 14 },
                callbacks: {
                    label(contexto) {
                        const total = contexto.dataset.data.reduce((soma, valor) => soma + valor, 0);
                        const percentual = ((contexto.raw / total) * 100).toFixed(1);
                        return `${obterRotulo(contexto)}: ${contexto.raw} (${percentual}%)`;
                    }
                }
            }
        }
    };
}

function montarGraficoVacinacao() {
    const status = Object.keys(vacinacaoDados.status);
    const opcoes = opcoesGraficoPainel("Vacinação do Rebanho", contexto => contexto.label);
    opcoes.plugins.legend = {
        position: "bottom",
        labels: { padding: 20, font: { size: 12 }, usePointStyle: true, pointStyle: "circle" }
    };

    graficos.vacina?.destroy();
    graficos.vacina = new Chart(document.getElementById("graficoVacina"), {
        type: "doughnut",
        data: {
            labels: status,
            datasets: [{
                data: status.map(situacao => contVacinacao(situacao)),
                backgroundColor: Object.values(vacinacaoDados.status).map(estilo => corDoTema(estilo.corGrafico)),
                borderWidth: 1
            }]
        },
        options: {
            ...opcoes,
            cutout: "60%",
            animation: { animateRotate: true, animateScale: true, duration: 1200, easing: "easeOutQuart" }
        }
    });
}

function montarGraficoContagem(campo, idCanvas, titulo) {
    const contagem = contarPorCampo(campo);
    graficos[campo]?.destroy();
    graficos[campo] = new Chart(document.getElementById(idCanvas), {
        type: "bar",
        data: {
            labels: Object.keys(contagem),
            datasets: [{
                label: "Quantidade",
                data: Object.values(contagem),
                backgroundColor: [
                    corDoTema("grafico-azul"),
                    corDoTema("grafico-verde"),
                    corDoTema("grafico-amarelo"),
                    corDoTema("grafico-vermelho"),
                    corDoTema("grafico-roxo")
                ],
                borderRadius: 12
            }]
        },
        options: {
            ...opcoesGraficoPainel(titulo, contexto => contexto.dataset.label),
            scales: {
                x: { grid: { display: false } },
                y: { grid: { color: corDoTema("grafico-grade") } }
            },
            animation: {
                duration: 1200,
                easing: "easeOutQuart",
                delay: contexto => contexto.dataIndex * 120
            }
        }
    });
}

function montarGraficos() {
    if (typeof Chart !== "function") {
        notificarTexto("Gráficos indisponíveis", "Não foi possível carregar a biblioteca de gráficos.", "erro");
        return;
    }

    montarGraficoVacinacao();
    montarGraficoMetasPainel();
    montarGraficoContagem("raca", "graficoRaca", "Quantidade de Raças");
    montarGraficoContagem("tipo", "graficoTipo", "Quantidade de Tipos");
}
