// Cadastro inicial, indicadores e histórico de lactações do relatório de leite.
const lactacaoInterface = (() => {
    const $id = id => document.getElementById(id);
    const data = valor => valor.split("-").reverse().join("/");
    const rotulos = { desconhecida: "Não informada", novilha: "Novilha", lactacao: "Em lactação", seca: "Seca" };
    let detalheAtual;
    let edicao;
    let abrirDetalhe;

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    function descrever({ situacao, dias, previsao }) {
        return [rotulos[situacao], dias && dias + (dias === 1 ? " dia" : " dias"),
            previsao && "Secagem sugerida em " + data(previsao)].filter(Boolean).join(" · ");
    }

    function mostrar(campo, visivel) {
        campo.disabled = !visivel;
        campo.parentElement.hidden = !visivel;
    }

    function atualizarCampos(form, leiteira = true) {
        const { situacaoInicial, inicio, secagem } = form.elements;
        if (!situacaoInicial.options.length) {
            for (const [valor, nome] of Object.entries(rotulos)) situacaoInicial.add(new Option(nome, valor));
            situacaoInicial.addEventListener("change", () => atualizarCampos(form));
        }
        mostrar(situacaoInicial, leiteira);
        mostrar(inicio, leiteira && ["lactacao", "seca"].includes(situacaoInicial.value));
        mostrar(secagem, leiteira && situacaoInicial.value === "seca");
        inicio.max = secagem.max = vacinacaoDados.hoje();
    }

    function lerInicial({ situacaoInicial, inicio, secagem }) {
        if (situacaoInicial.value === "desconhecida") return null;
        return {
            situacao: situacaoInicial.value,
            inicio: inicio.disabled ? null : inicio.value,
            secagem: secagem.disabled ? null : secagem.value
        };
    }

    function renderizar({ linhas, lactacao }, fim) {
        $id("tituloLactacao").textContent = "Lactação em " + data(fim);
        const { totais, media, agenda } = lactacao;
        const nomes = { total: "Leiteiras", lactacao: "Em lactação", seca: "Secas", novilha: "Novilhas", desconhecida: "Sem informação" };
        const cards = Object.entries(totais).map(([chave, valor]) => {
            const item = document.createElement("div");
            item.append(elemento("dt", nomes[chave]), elemento("dd", valor));
            return item;
        });
        exibirCardsResumo($id("resumoLactacao"), cards);
        $id("mediaLactacao").textContent = "Média das vacas em lactação no período · " +
            relatorioDados.medida(media, "L/vaca/dia", 1);
        $id("agendaLactacao").hidden = !agenda.length;
        const animais = new Map(linhas.map(animal => [animal.id, animal]));
        $id("secagensPrevistas").replaceChildren(...agenda.map(({ id, previsao }) => {
            const animal = animais.get(id);
            const item = document.createElement("li");
            const botao = elemento("button", animal.nome + " · " + animal.identificacao, "relatorio-link");
            botao.type = "button";
            botao.addEventListener("click", () => abrirDetalhe(animal));
            const aviso = previsao < fim ? "Revisar" : previsao === fim ? "Hoje" : "Próximos 30 dias";
            item.append(botao, elemento("span", aviso + " · " + data(previsao),
                "relatorio-situacao" + (previsao <= fim ? " relatorio-situacao-atencao" : "")));
            return item;
        }));
    }

    function colunas(linha, animal) {
        const { situacao, dias, previsao } = animal.lactacao;
        const coluna = document.createElement("td");
        coluna.append(elemento("span", rotulos[situacao], "relatorio-situacao" +
            (dias ? " relatorio-situacao-meta" : "")));
        if (animal.registros && situacao === "desconhecida") {
            coluna.append(elemento("small", "Confira a situação inicial.", "relatorio-situacao-atencao"));
        }
        if (dias) coluna.append(elemento("small", dias + (dias === 1 ? " dia" : " dias")));
        if (previsao) coluna.append(elemento("small", "Secagem sugerida em " + data(previsao)));
        linha.append(coluna, elemento("td", animal.acompanhaReproducao
            ? matrizesInterface.situacoes[animal.reproducao] : "Não acompanhada"));
    }

    function detalhar(conteudo, animal, fim, montarHistorico) {
        detalheAtual = animal;
        const { lactacao } = animal;
        const atual = fim === vacinacaoDados.hoje();
        const bloco = document.createElement("div");
        bloco.append(elemento("p", descrever(lactacao), "relatorio-nota"));
        if (lactacao.semCiclo.quantidade) {
            const { quantidade, litros } = lactacao.semCiclo;
            const texto = quantidade === 1 ? "1 medição sem ciclo" : quantidade + " medições sem ciclo";
            const aviso = texto + " até " + data(fim) + " · " + relatorioDados.medida(litros, "L") +
                ". Confira o último parto e a secagem antes de completar a situação inicial.";
            bloco.append(elemento("p", aviso, "relatorio-situacao relatorio-situacao-atencao aviso-lactacao"));
        }
        const acoes = elemento("div", "", "acoes-historico");
        if (atual) {
            acoes.append(botaoHistorico("Situação inicial", "pen", () => abrirFormulario()));
            if (animal.acompanhaReproducao) {
                acoes.append(botaoHistorico("Registrar parto", "plus", () => {
                    $id("detalheRelatorio").close();
                    relatorioInterface.abrir({ maeId: animal.id, tipoEvento: "parto" });
                }));
            } else {
                bloco.append(elemento("p", "Para registrar novos partos, ative o acompanhamento reprodutivo em Animais.", "relatorio-nota"));
            }
        } else {
            bloco.append(elemento("p", "Para alterar a lactação, consulte o relatório até hoje.", "relatorio-nota"));
        }
        const linhas = lactacao.ciclos.map((ciclo, indice) => {
            const valores = [data(ciclo.inicio), ciclo.partoId ? "Matrizes" : "Inicial",
                ciclo.secagem ? data(ciclo.secagem) : ciclo.encerrado ? "Não informada" : "Em andamento",
                relatorioDados.medida(ciclo.litros, "L")];
            if (atual) {
                const botao = botaoHistorico(ciclo.secagem ? "Editar secagem" : "Registrar secagem", "calendar-days");
                botao.dataset.ciclo = indice;
                valores.push(botao);
            }
            return valores;
        });
        bloco.append(acoes, montarHistorico("Lactações até " + data(fim),
            ["Parto", "Origem", "Secagem", "Leite registrado", ...(atual ? ["Ações"] : [])],
            linhas.reverse(), "Nenhum início de lactação informado."));
        conteudo.prepend(bloco);
    }

    function abrirFormulario(ciclo) {
        const form = $id("formLactacao");
        const { situacaoInicial, inicio, secagem } = form.elements;
        const { nome, lactacao } = detalheAtual;
        edicao = ciclo;
        form.reset();
        atualizarCampos(form);
        situacaoInicial.options[0].disabled = Boolean(lactacao.inicial);
        inicio.readOnly = Boolean(ciclo);
        secagem.required = !ciclo?.secagem;
        inicio.value = ciclo?.inicio ?? lactacao.inicial?.inicio ?? "";
        secagem.value = (ciclo ?? lactacao.inicial)?.secagem ?? "";
        if (ciclo) {
            mostrar(situacaoInicial, false);
            mostrar(inicio, true);
            mostrar(secagem, true);
        } else {
            situacaoInicial.value = lactacao.inicial?.situacao ?? "desconhecida";
            atualizarCampos(form);
        }
        $id("tituloFormLactacao").textContent = (ciclo ? "Secagem" : "Situação inicial") + " · " + nome;
        $id("orientacaoLactacao").textContent = ciclo
            ? "A partir dessa data não será possível lançar leite." + (ciclo.secagem ? " Limpe a data para desfazer a secagem." : "")
            : "Informe a situação anterior ao primeiro parto registrado em Matrizes. Registre os novos partos em Matrizes.";
        $id("dialogLactacao").showModal();
    }

    function iniciar(salvarFormulario, abrir) {
        abrirDetalhe = abrir;
        $id("conteudoDetalheRelatorio").addEventListener("click", evento => {
            const botao = evento.target.closest("button[data-ciclo]");
            if (botao) abrirFormulario(detalheAtual.lactacao.ciclos[Number(botao.dataset.ciclo)]);
        });
        $id("formLactacao").addEventListener("submit", evento => salvarFormulario(evento, async campos => {
            const animal = detalheAtual;
            const secagem = campos.secagem.value || null;
            const dados = { revisao: animal.lactacao.revisao };
            if (edicao?.partoId) Object.assign(dados, { partoId: edicao.partoId, inicio: edicao.inicio, secagem });
            else if (edicao) dados.inicial = { situacao: secagem ? "seca" : "lactacao", inicio: edicao.inicio, secagem };
            else dados.inicial = lerInicial(campos);
            await relatorioDados.salvarLactacao(animal.id, dados);
            $id("detalheRelatorio").close();
            return { titulo: "Lactação atualizada", descricao: animal.nome, aposSalvar: () => abrirDetalhe(animal) };
        }, { erro: "Erro ao salvar a lactação" }));
    }

    return { iniciar, atualizarCampos, lerInicial, renderizar, colunas, detalhar, descrever };
})();
