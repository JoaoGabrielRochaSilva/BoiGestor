/* Indicadores e gráficos do painel geral. */

// O canvas usa o valor resolvido da variável CSS.
function corDoTema(nome) {
    return getComputedStyle(document.documentElement).getPropertyValue("--cor-" + nome).trim();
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

const graficos = {
        vacina: null,
        raca: null,
        tipo: null,
        metas: null,
        peso: null,
        linhaTempo: null
    };

//Destruir graficos criados
function DestruirGrafico(grafico) {
    if (grafico)
        grafico.destroy();
}

let consultaMetasPainel;

async function montarGraficoMetasPainel() {
    consultaMetasPainel?.abort();
    const controle = new AbortController();
    consultaMetasPainel = controle;
    const area = document.getElementById("areaGraficoMetasPainel");
    const mensagem = document.getElementById("mensagemMetasPainel");
    DestruirGrafico(graficos.metas);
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

//Monta os graficos dinamicamente no dashboard
function montarGraficos() {
    if (typeof Chart !== "function") {
        notificarTexto("Gráficos indisponíveis", "Não foi possível carregar a biblioteca de gráficos.", "erro");
        return;
    }

    const vacina = document.getElementById("graficoVacina");
    const raca = document.getElementById("graficoRaca");
    const tipo = document.getElementById("graficoTipo");

    DestruirGrafico(graficos.vacina);

    graficos.vacina = new Chart(vacina, {
        type: "doughnut",

        data: {
            labels: Object.keys(vacinacaoDados.status),
            datasets: [{
                data: Object.keys(vacinacaoDados.status).map(status => contVacinacao(status)),
                backgroundColor: Object.values(vacinacaoDados.status).map(estilo => corDoTema(estilo.corGrafico)),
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

                    backgroundColor: corDoTema("grafico-tooltip"),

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

    montarGraficoMetasPainel();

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
                    corDoTema("grafico-azul"),
                    corDoTema("grafico-verde"),
                    corDoTema("grafico-amarelo"),
                    corDoTema("grafico-vermelho"),
                    corDoTema("grafico-roxo"),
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

                    backgroundColor: corDoTema("grafico-tooltip"),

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
                        color: corDoTema("grafico-grade")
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
                    corDoTema("grafico-azul"),
                    corDoTema("grafico-verde"),
                    corDoTema("grafico-amarelo"),
                    corDoTema("grafico-vermelho"),
                    corDoTema("grafico-roxo"),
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

                    backgroundColor: corDoTema("grafico-tooltip"),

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
                        color: corDoTema("grafico-grade")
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
