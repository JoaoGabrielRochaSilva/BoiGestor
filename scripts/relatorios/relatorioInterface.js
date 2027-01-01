/*
    Filtros, formulários e visualização da aba Alimentação e desempenho.
*/
const relatorioInterface = (() => {
    const { finalidades, requisitar, listar, medida } = relatorioDados;
    const $id = id => document.getElementById(id);
    let opcoes = { animais: [], lotes: [] };
    let lotesMatrizes = [];
    let consulta;
    let consultaDetalhe;
    let filtrosAtivos;
    let relatorioAtual;
    let filtroTabela = { nome: "", identificacao: "", raca: "", situacao: "" };
    let grafico;
    let paginacaoHistoricos = [];
    let iniciado = false;
    let modoLancamento;
    let registroEmEdicao;
    const registrosExibidos = new Map();

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    function sinalizarErro(titulo, erro, dialog) {
        if (erro.status === 401) {
            opcoes = { animais: [], lotes: [] };
            lotesMatrizes = [];
            relatorioAtual = null;
            filtrosAtivos = null;
            $id("conteudoRelatorio").hidden = true;
            $id("conteudoMatrizesRelatorio").hidden = true;
            $id("entrarRelatorio").hidden = false;
            atualizarBotoes(false);
        }
        const form = dialog?.querySelector("form");
        if (form) notificarErroFormulario(form, titulo, erro, { loteId: "lote", reprodutorId: "reprodutor", alvoId: "alvo" });
        else notificarTexto(titulo, erro.message, "erro", dialog);
    }

    function atualizarBotoes(disponiveis) {
        $id("abrirPerfilRelatorio").disabled = !disponiveis || !opcoes.animais.some(animal => animal.finalidade);
        $id("abrirLoteRelatorio").disabled = !disponiveis;
        $id("abrirTratoRelatorio").disabled = !disponiveis;
        $id("abrirMedicaoRelatorio").disabled = !disponiveis;
    }

    function dataExibida(data) {
        return data ? data.split("-").reverse().join("/") : "—";
    }

    function opcoesSelect(select, itens, rotulo, selecionado = "") {
        select.replaceChildren(new Option(rotulo, ""), ...itens.map(item => new Option(item.nome, item.id)));
        select.value = itens.some(item => item.id === selecionado) ? selecionado : "";
    }

    function animaisDaFinalidade(finalidade) {
        return opcoes.animais.filter(animal => animal.finalidade === finalidade);
    }

    function lotesDaFinalidade(finalidade) {
        return finalidade === "matriz" ? lotesMatrizes : opcoes.lotes.filter(lote => lote.finalidade === finalidade);
    }

    function rotularAnimais(animais) {
        return animais.map(animal => ({
            id: animal.id,
            nome: animal.identificacao ? animal.nome + " · " + animal.identificacao : animal.nome
        }));
    }

    function atualizarLotesDoFiltro() {
        const { lote, finalidade } = $id("filtrosRelatorio").elements;
        opcoesSelect(lote, lotesDaFinalidade(finalidade.value), "Todos os lotes", lote.value);
    }

    function lerFiltros() {
        return Object.fromEntries(new FormData($id("filtrosRelatorio")).entries());
    }

    function invalidarResultado(mensagem = "") {
        consulta?.abort();
        relatorioAtual = null;
        $id("conteudoRelatorio").hidden = true;
        $id("conteudoMatrizesRelatorio").hidden = true;
        $id("recarregarRelatorio").hidden = true;
        atualizarBotoes(false);
        $id("mensagemRelatorio").textContent = mensagem;
    }

    // Uma nova consulta substitui a anterior. Após uma gravação, a tentativa de recuperação só repete a leitura.
    async function carregar({ alteracaoSalva = false } = {}) {
        invalidarResultado();
        const filtros = lerFiltros();
        const matrizes = filtros.finalidade === "matriz";
        if (!validarFormulario($id("filtrosRelatorio"), {
            fim: () => {
                const dias = (Date.parse(filtros.fim) - Date.parse(filtros.inicio)) / 86_400_000;
                if (dias < 0) return "A data final deve ser igual ou posterior à inicial.";
                if (dias >= 366) return "Informe um período de até 366 dias.";
                if ((matrizes || filtros.finalidade === "leite") && filtros.fim > vacinacaoDados.hoje()) return "A data final deve ser até hoje.";
            }
        })) return;

        const controle = new AbortController();
        consulta = controle;
        const restaurar = iniciarAcaoBotao($id("filtrosRelatorio").querySelector('[type="submit"]'), "Aplicando…", controle.signal);
        const mensagem = $id("mensagemRelatorio");
        $id("entrarRelatorio").hidden = true;
        mensagem.textContent = "Carregando relatório…";

        try {
            if (matrizes) {
                const dados = await matrizesDados.opcoes(controle.signal);
                if (controle.signal.aborted) return;
                lotesMatrizes = dados.lotes;
                atualizarLotesDoFiltro();
                if (!lotesMatrizes.some(lote => lote.id === filtros.lote)) delete filtros.lote;
                const resultado = await matrizesDados.listar(filtros, controle.signal);
                if (controle.signal.aborted) return;
                matrizesInterface.renderizar(resultado, filtros, dados);
                mensagem.textContent = "";
                return true;
            }

            // A finalidade e o lote podem mudar enquanto outra aba cadastra ou remove animais.
            const dados = await requisitar("/opcoes", { signal: controle.signal });
            if (controle.signal.aborted) return;
            opcoes = dados;
            atualizarLotesDoFiltro();

            if (!lotesDaFinalidade(filtros.finalidade).some(lote => lote.id === filtros.lote)) delete filtros.lote;
            const resultado = await listar(filtros, controle.signal);
            if (controle.signal.aborted) return;

            const manterPagina = filtrosAtivos && ["finalidade", "lote", "inicio", "fim"]
                .every(campo => filtrosAtivos[campo] === filtros[campo]);
            filtrosAtivos = filtros;
            relatorioAtual = resultado;
            $id("conteudoRelatorio").hidden = false;
            renderizar(resultado, filtros, Boolean(manterPagina));
            atualizarBotoes(true);
            mensagem.textContent = "";
        } catch (erro) {
            if (controle.signal.aborted || QualAba() !== "Relatório") return;

            mensagem.textContent = "";
            $id("conteudoRelatorio").hidden = true;
            $id("recarregarRelatorio").hidden = erro.status === 401;
            if (alteracaoSalva && erro.status !== 401) {
                notificarTexto(alteracaoSalva.titulo,
                    alteracaoSalva.descricao + " Use “Tentar novamente” para atualizar o relatório.", "aviso");
            } else {
                const titulo = alteracaoSalva ? alteracaoSalva.titulo : "Erro ao carregar o relatório";
                sinalizarErro(titulo, erro);
            }
        } finally {
            restaurar();
        }
    }

    function atualizarAcoes() {
        const finalidade = $id("filtrosRelatorio").elements.finalidade.value;
        const matrizes = finalidade === "matriz";
        $id("acoesRelatorioDesempenho").hidden = matrizes;
        $id("tituloAbaRelatorio").textContent = matrizes ? "Relatório de matrizes" : "Alimentação e desempenho";
        $id("subtituloAbaRelatorio").textContent = matrizes ? "Acompanhe a reprodução e os partos previstos."
            : "Acompanhe o trato do lote e a evolução de cada animal.";
        if (matrizes) return;
        const nomes = { engorda: "Registrar pesagem", leite: "Registrar leite", reprodutor: "Registrar coberturas" };
        $id("abrirMedicaoRelatorio").querySelector("span").textContent = nomes[finalidade];
    }

    function renderizarGrafico(serie, filtros) {
        const { finalidade, inicio, fim } = filtros;
        const area = $id("areaGraficoRelatorio");
        grafico?.destroy();
        grafico = null;
        area.hidden = !serie.length || typeof Chart === "undefined";
        if (area.hidden) return;
        const canvas = $id("graficoDesempenhoRelatorio");
        const unidade = finalidades[finalidade].medida;
        const formatarDia = instante => new Date(instante * 86_400_000).toISOString().slice(0, 10);
        const datas = serie.length === 1 ? "1 data" : serie.length + " datas";
        canvas.setAttribute("aria-label", finalidades[finalidade].grafico + ". " + datas + " com registros.");
        grafico = new Chart(canvas, {
            type: finalidade === "reprodutor" ? "bar" : "line",
            data: {
                datasets: [{
                    data: serie.map(ponto => ({ x: Date.parse(ponto.data) / 86_400_000, y: ponto.valor, animais: ponto.animais })),
                    borderColor: corDoTema("marca"),
                    backgroundColor: corDoTema("grafico-verde-claro"),
                    borderWidth: 2,
                    pointRadius: 3,
                    tension: 0,
                    maxBarThickness: 28
                }]
            },
            options: {
                maintainAspectRatio: false,
                animation: animacaoGrafico({ duration: 550, easing: "easeOutQuart" }),
                scales: {
                    x: {
                        type: "linear",
                        min: Date.parse(inicio) / 86_400_000 - 0.5,
                        max: Date.parse(fim) / 86_400_000 + 0.5,
                        ticks: {
                            maxTicksLimit: 6, precision: 0, includeBounds: false,
                            callback: instante => dataExibida(formatarDia(instante)).slice(0, 5)
                        }
                    },
                    y: { beginAtZero: finalidade !== "engorda", ticks: { maxTicksLimit: 5 } }
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            title: itens => dataExibida(formatarDia(itens[0].parsed.x)),
                            label: item => medida(item.parsed.y, unidade) + " · " +
                                item.raw.animais + (item.raw.animais === 1 ? " animal" : " animais")
                        }
                    }
                }
            }
        });
    }

    function totalTrato(trato) {
        if (!trato.lancamentos) return "Nenhum trato registrado no período.";
        if (trato.diferenca === null) return "Registre o planejado e o fornecido na mesma data para comparar.";
        const comparaveis = trato.comparaveis + " de " + trato.lancamentos + " lançamentos comparáveis";
        if (Math.abs(trato.diferenca) < 0.005) return "Fornecido igual ao planejado · " + comparaveis + ".";
        const direcao = trato.diferenca < 0 ? " abaixo" : " acima";
        return medida(Math.abs(trato.diferenca), "kg") + direcao + " do planejado · " + comparaveis + ".";
    }

    function renderizarTrato(trato) {
        const maior = Math.max(trato.planejado ?? 0, trato.fornecido ?? 0, 1);
        for (const [id, valor] of [["tratoPlanejadoRelatorio", trato.planejado], ["tratoFornecidoRelatorio", trato.fornecido]]) {
            const campo = $id(id);
            campo.textContent = medida(valor, "kg");
            const faixa = campo.nextElementSibling;
            faixa.hidden = valor === null;
            faixa.firstElementChild.style.width = valor === null ? "0%" : valor / maior * 100 + "%";
        }
        $id("coberturaTratoRelatorio").textContent = totalTrato(trato);
    }

    function renderizar(dados, filtros, manterPagina) {
        const { finalidade, lote } = filtros;
        const tipo = finalidades[finalidade];
        const loteAtual = opcoes.lotes.find(item => item.id === lote);
        $id("descricaoEvolucaoRelatorio").textContent = tipo.grafico;
        const unidadeGrupo = finalidade === "leite" ? "L/vaca/dia" : tipo.unidade;
        $id("indicadorRelatorio").textContent = medida(dados.indicador, unidadeGrupo, tipo.casas);
        $id("painelLactacao").hidden = finalidade !== "leite";
        if (finalidade === "leite") lactacaoInterface.renderizar(dados, filtros.fim);
        const total = dados.linhas.length;
        const cobertura = dados.cobertura + " de " + total +
            (total === 1 ? " animal com dados para o indicador." : " animais com dados para o indicador.");
        const resumo = finalidade === "engorda" ? "Ganho médio diário do grupo. "
            : finalidade === "leite" ? "Média diária do grupo nos dias medidos. " : "Total de coberturas no período. ";
        $id("coberturaRelatorio").textContent = dados.cobertura ? resumo + cobertura : cobertura;
        $id("tituloTratoRelatorio").textContent = loteAtual ? "Trato do lote" : "Trato dos lotes";
        $id("dietaLoteRelatorio").textContent = loteAtual
            ? loteAtual.nome + (loteAtual.dieta ? " · " + loteAtual.dieta : " · Dieta não cadastrada")
            : "Totais por lote. Consulte o trato individual na ficha do animal.";
        renderizarTrato(dados.tratoLote);
        const descricao = finalidade === "reprodutor"
            ? "A situação compara o total de coberturas no período à meta individual ou do lote."
            : "A situação compara o indicador do período à meta individual ou do lote.";
        $id("descricaoSituacaoRelatorio").textContent = descricao + (loteAtual ? " O filtro usa o lote atual de cada animal." : "");
        atualizarTabelaDesempenho(manterPagina);
        renderizarGrafico(dados.serie, filtros);
    }

    // O filtro da tabela atua apenas nas linhas. Os indicadores e o gráfico usam o período e o lote da aba.
    function filtrarLinhas(linhas) {
        const nome = filtroTabela.nome.toLowerCase();
        const identificacao = filtroTabela.identificacao.toLowerCase();
        const raca = filtroTabela.raca.toLowerCase();
        const situacao = filtroTabela.situacao;
        return linhas.filter(animal => {
            if (!animal.nome.toLowerCase().includes(nome)) return false;
            if (!String(animal.identificacao ?? "").toLowerCase().includes(identificacao)) return false;
            if (!String(racaExibida(animal) ?? "").toLowerCase().includes(raca)) return false;
            if (situacao === "Dados insuficientes") {
                return animal.indicador === null;
            }
            return !situacao || animal.situacao === situacao;
        });
    }

    function atualizarTabelaDesempenho(manterPagina = true) {
        const { linhas } = relatorioAtual;
        const { finalidade } = filtrosAtivos;
        const selecionados = filtrarLinhas(linhas);
        const ativo = Object.values(filtroTabela).some(Boolean);
        const total = linhas.length + (linhas.length === 1 ? " animal" : " animais");
        $id("totalAnimaisRelatorio").textContent = ativo ? selecionados.length + " de " + total : total;
        const vazio = $id("vazioAnimaisRelatorio");
        vazio.hidden = Boolean(selecionados.length);
        vazio.textContent = linhas.length
            ? "Nenhum animal corresponde aos filtros da tabela."
            : "Nenhum animal para esta seleção. Use Configurar animal para definir a finalidade ou o lote.";
        $id("areaTabelaRelatorio").hidden = !selecionados.length;
        atualizarTabelaPaginada("tabelaDesempenhoRelatorio", tabela => {
            renderizarTabela(tabela, selecionados, finalidades[finalidade], finalidade);
            return selecionados.length > 0;
        }, { manterPagina, sortable: false });
    }

    function iniciarFiltroTabela() {
        const dialog = $id("filtroTabelaRelatorio");
        const form = $id("formFiltroTabelaRelatorio");
        $id("abrirFiltroTabelaRelatorio").addEventListener("click", () => {
            for (const [campo, valor] of Object.entries(filtroTabela)) form.elements[campo].value = valor;
            dialog.showModal();
        });
        form.addEventListener("submit", evento => {
            evento.preventDefault();
            const { nome, identificacao, raca, situacao } = form.elements;
            filtroTabela = {
                nome: nome.value.trim(),
                identificacao: identificacao.value.trim(),
                raca: raca.value.trim(),
                situacao: situacao.value
            };
            atualizarTabelaDesempenho(false);
            dialog.close();
        });
        $id("limparFiltroTabelaRelatorio").addEventListener("click", () => {
            form.reset();
            form.requestSubmit();
        });
    }

    function renderizarTabela(tabela, linhas, tipo, finalidade) {
        const engorda = finalidade === "engorda";
        const nomeIndicador = { engorda: "Ganho diário", leite: "Média diária", reprodutor: "Coberturas" };
        const leite = finalidade === "leite";
        tabela.classList.toggle("relatorio-leite", leite);
        const colunas = ["Animal", ...(leite ? ["Lactação", "Reprodução"] : []),
            ...(engorda ? ["Peso inicial", "Peso final"] : ["Dias registrados"]), nomeIndicador[finalidade], "Meta", "Situação"];
        tabela.tHead.rows[0].replaceChildren(...colunas.map((texto, indice) => {
            const secundaria = leite ? indice === 3 : indice === 1 || (engorda && indice === 2);
            const coluna = elemento("th", texto, secundaria ? "relatorio-coluna-secundaria" : "");
            coluna.scope = "col";
            return coluna;
        }));
        tabela.tBodies[0].replaceChildren(...linhas.map(animal => {
            const linha = document.createElement("tr");
            const nome = document.createElement("td");
            const botao = elemento("button", animal.nome, "relatorio-link");
            botao.type = "button";
            botao.dataset.animalId = animal.id;
            const lote = opcoes.lotes.find(item => item.id === animal.loteId);
            const contexto = [animal.identificacao, lote?.nome, animal.dietaOrigem === "Individual" ? "Dieta individual" : null];
            nome.append(botao, elemento("small", contexto.filter(Boolean).join(" · ")));

            linha.append(nome);
            if (leite) lactacaoInterface.colunas(linha, animal);
            if (engorda) {
                [animal.registros > 1 ? animal.primeira : null, animal.ultima].forEach(ponto => {
                    const coluna = elemento("td", medida(ponto?.valor, "kg"), "relatorio-coluna-secundaria");
                    if (ponto) coluna.append(elemento("small", dataExibida(ponto.data)));
                    linha.append(coluna);
                });
            } else {
                linha.append(elemento("td", String(animal.registros), "relatorio-coluna-secundaria"));
            }

            const indicador = elemento("td", medida(animal.indicador, tipo.unidade, tipo.casas));
            if (engorda && animal.indicador !== null) {
                const ganho = animal.ultima.valor - animal.primeira.valor;
                indicador.append(elemento("small", (ganho > 0 ? "+" : "") + medida(ganho, "kg") + " no período"));
            }
            const meta = elemento("td", medida(animal.meta, tipo.unidade, tipo.casas));
            if (animal.metaOrigem) meta.append(elemento("small", animal.metaOrigem));
            const situacao = document.createElement("td");
            const classe = { "Meta atingida": "relatorio-situacao-meta", "Abaixo da meta": "relatorio-situacao-atencao" };
            situacao.append(elemento("span", animal.situacao, "relatorio-situacao " + (classe[animal.situacao] ?? "")));
            linha.append(indicador, meta, situacao);
            return linha;
        }));
    }

    function montarHistorico(titulo, colunas, linhas, vazio) {
        const secao = document.createElement("section");
        secao.append(elemento("h3", titulo));
        if (!linhas.length) {
            secao.append(elemento("p", vazio, "relatorio-nota"));
            return secao;
        }

        const rolagem = elemento("div", "", "relatorio-rolagem");
        const tabela = elemento("table", "", "relatorio-tabela");
        tabela.setAttribute("aria-label", titulo);
        const linhaCabecalho = tabela.createTHead().insertRow();
        linhaCabecalho.append(...colunas.map(texto => {
            const coluna = elemento("th", texto);
            coluna.scope = "col";
            return coluna;
        }));
        const corpo = tabela.createTBody();
        for (const valores of linhas) {
            const linha = corpo.insertRow();
            for (const [indice, valor] of valores.entries()) {
                const celula = linha.insertCell();
                celula.dataset.rotulo = colunas[indice];
                celula.append(valor);
            }
        }
        rolagem.append(tabela);
        secao.append(rolagem);
        return secao;
    }

    // A paginação recria os botões. Os dados ficam fora do HTML, indexados por lançamento.
    function acoesRegistro(item) {
        if (!item.id) return "Vem de Matrizes";
        registrosExibidos.set(item.id, item);
        const acoes = elemento("div", "", "acoes-historico");
        acoes.dataset.registro = item.id;
        const editar = botaoHistorico("Editar", "pen");
        const excluir = botaoHistorico("Excluir", "trash-can", null, true);
        editar.dataset.acaoRegistro = "editar";
        excluir.dataset.acaoRegistro = "excluir";
        acoes.append(editar, excluir);
        return acoes;
    }

    function confirmarExclusao({ dialog, titulo, descricao, executar, sucesso }) {
        confirmarRemocao({
            titulo, descricao, executar,
            atualizar: async () => {
                avisarAlteracao();
                dialog.close();
                const confirmacao = { titulo: sucesso, descricao: "Consulte os dados atualizados no relatório." };
                notificarTexto(sucesso, "", "sucesso");
                await carregar({ alteracaoSalva: confirmacao });
            }
        });
    }

    function configurarExclusaoLote(form, lote) {
        const botao = form.querySelector("[data-excluir-lote]");
        botao.hidden = !lote;
        botao.onclick = lote && (() => confirmarExclusao({
            dialog: form.closest("dialog"), titulo: "Excluir lote", sucesso: "Lote excluído",
            descricao: `Excluir o lote “${lote.nome}”? Lotes com animais vinculados ou registros de trato são preservados.`,
            executar: () => requisitar("/lotes/" + encodeURIComponent(lote.id), { metodo: "DELETE", dados: { revisao: lote.revisao } })
        }));
    }

    function acionarRegistro(evento) {
        const botao = evento.target.closest("[data-acao-registro]");
        if (!botao) return;
        const item = registrosExibidos.get(botao.closest("[data-registro]").dataset.registro);
        if (!item) return;
        const dialog = $id("detalheRelatorio");
        if (botao.dataset.acaoRegistro === "editar") {
            dialog.close();
            abrirLancamento(item.tipo.startsWith("trato_") ? "trato" : "desempenho", item);
            return;
        }
        const opcoesAlvo = item.tipo === "trato_lote" ? opcoes.lotes : rotularAnimais(opcoes.animais);
        const alvo = opcoesAlvo.find(opcao => opcao.id === item.alvoId);
        const tipo = { leite: "leite", reprodutor: "coberturas manuais", trato_lote: "trato do lote", trato_animal: "trato individual" };
        confirmarExclusao({
            dialog, titulo: "Excluir lançamento", sucesso: "Lançamento excluído",
            descricao: `Excluir o registro de ${tipo[item.tipo]} de ${alvo?.nome ?? "destino selecionado"} em ${dataExibida(item.data)}?` +
                (item.tipo === "reprodutor" ? " As coberturas vinculadas às matrizes voltarão a contar nesse dia." : ""),
            executar: () => requisitar("/registros/" + encodeURIComponent(item.id), { metodo: "DELETE", dados: { revisao: item.revisao } })
        });
    }

    function historicoTrato(titulo, registros, lotesPorId) {
        const colunas = ["Data", ...(lotesPorId ? ["Lote"] : []), "Planejado", "Fornecido", "Observação", "Ações"];
        const linhas = registros.map(item => [
            dataExibida(item.data),
            ...(lotesPorId ? [lotesPorId.get(item.loteId) ?? "—"] : []),
            medida(item.planejado, "kg"), medida(item.fornecido, "kg"), item.observacao || "—", acoesRegistro(item)
        ]);
        return montarHistorico(titulo, colunas, linhas, "Nenhum trato registrado no período.");
    }

    function mostrarDialog(id) {
        const dialog = $id(id);
        const mensagem = dialog.querySelector('[role="status"]');
        if (mensagem) mensagem.textContent = "";
        dialog.showModal();
    }

    async function abrirDetalhe(animal) {
        registrosExibidos.clear();
        const filtros = { ...filtrosAtivos, animal: animal.id };
        const mensagem = $id("mensagemDetalheRelatorio");
        const conteudo = $id("conteudoDetalheRelatorio");
        const tipo = finalidades[filtros.finalidade];
        consultaDetalhe?.abort();
        destruirPaginacaoHistoricos();
        const controle = new AbortController();
        consultaDetalhe = controle;

        $id("tituloDetalheRelatorio").textContent = animal.nome;
        $id("descricaoDetalheRelatorio").textContent =
            tipo.nome + " · " + dataExibida(filtros.inicio) + " a " + dataExibida(filtros.fim);
        conteudo.replaceChildren();
        mostrarDialog("detalheRelatorio");
        mensagem.textContent = "Carregando lançamentos…";
        try {
            const { linhas: [detalhe] } = await listar(filtros, controle.signal);
            if (controle.signal.aborted) return;
            mensagem.textContent = "";
            const dieta = detalhe.dieta ? "Dieta " + detalhe.dietaOrigem.toLowerCase() + " · " + detalhe.dieta
                : "Dieta não cadastrada.";
            const titulo = { engorda: "Pesagens", leite: "Registros de leite", reprodutor: "Registros de cobertura" };
            const engorda = filtros.finalidade === "engorda";
            const colunas = ["Data", "Medição", "Observação"];
            if (!engorda) colunas.push("Ações");
            const linhas = detalhe.medidas.map(item => {
                const observacao = item.valorManual === undefined
                    ? item.observacao || "—"
                    : `Total manual de ${item.valorManual} abaixo do registrado em Matrizes. Revise o lançamento. ${item.observacao || ""}`.trim();
                const linha = [dataExibida(item.data), medida(item.valor, tipo.medida, tipo.casasMedida), observacao];
                if (!engorda) linha.push(acoesRegistro(item));
                return linha;
            });
            conteudo.append(
                elemento("p", dieta, "relatorio-nota"),
                montarHistorico(titulo[filtros.finalidade], colunas, linhas, "Nenhuma medição registrada no período."),
                historicoTrato("Trato individual", detalhe.tratoIndividual)
            );
            if (engorda) {
                conteudo.prepend(botaoHistorico("Gerenciar pesagens", "weight-scale", evento =>
                    abrirPesagens(animal.id, evento.currentTarget)));
            }
            if (filtros.finalidade === "leite") lactacaoInterface.detalhar(conteudo, detalhe, filtros.fim, montarHistorico);
            paginarHistoricos(conteudo);
        } catch (erro) {
            if (controle.signal.aborted) return;
            mensagem.textContent = "";
            sinalizarErro("Erro ao carregar os lançamentos", erro, $id("detalheRelatorio"));
        }
    }

    function abrirHistoricoTrato() {
        registrosExibidos.clear();
        const { lote, finalidade, inicio, fim } = filtrosAtivos;
        const lotes = lotesDaFinalidade(finalidade);
        const nomeLote = lotes.find(item => item.id === lote)?.nome;
        const lotesPorId = lote ? null : new Map(lotes.map(item => [item.id, item.nome]));
        consultaDetalhe?.abort();
        destruirPaginacaoHistoricos();
        $id("tituloDetalheRelatorio").textContent = nomeLote ? "Trato de " + nomeLote : "Trato dos lotes";
        $id("descricaoDetalheRelatorio").textContent = dataExibida(inicio) + " a " + dataExibida(fim);
        const historico = historicoTrato("Lançamentos", relatorioAtual.tratoLoteRegistros, lotesPorId);
        $id("conteudoDetalheRelatorio").replaceChildren(historico);
        mostrarDialog("detalheRelatorio");
        paginarHistoricos(historico);
    }

    function paginarHistoricos(conteudo) {
        if (typeof simpleDatatables === "undefined") return;
        paginacaoHistoricos = [...conteudo.querySelectorAll("table")]
            .map(tabela => criarTabelaPaginada(tabela, { sortable: false }));
    }

    function destruirPaginacaoHistoricos() {
        paginacaoHistoricos.forEach(tabela => tabela.destroy());
        paginacaoHistoricos = [];
    }

    function configurarCampoMeta(form, finalidade, rotulo) {
        const unidade = finalidades[finalidade]?.meta;
        form.querySelector("[data-meta-relatorio]").textContent = unidade ? rotulo + " (" + unidade + ")" : rotulo;
        form.elements.meta.step = finalidade === "reprodutor" ? "1" : finalidade === "leite" ? "0.1" : "0.01";
        form.elements.meta.min = form.elements.meta.step;
        form.elements.meta.max = { engorda: 100, leite: 10_000, reprodutor: 100_000 }[finalidade] ?? "";
    }

    function atualizarPerfil() {
        const form = $id("formPerfilRelatorio");
        const campos = form.elements;
        const animal = opcoes.animais.find(item => item.id === campos.animal.value);
        const finalidade = animal?.finalidade;
        form.dataset.revisao = animal?.revisaoPerfil ?? 0;
        campos.finalidadeExibida.value = finalidades[finalidade]?.nome ?? "";
        campos.dieta.value = animal?.dieta ?? "";
        campos.meta.value = animal?.meta ?? "";
        opcoesSelect(campos.lote, lotesDaFinalidade(finalidade), "Sem lote", animal?.loteId);
        configurarCampoMeta(form, finalidade, "Meta individual");
    }

    function abrirPerfil() {
        const form = $id("formPerfilRelatorio");
        form.reset();
        const configuraveis = opcoes.animais.filter(animal => animal.finalidade);
        opcoesSelect(form.elements.animal, rotularAnimais(configuraveis), "Selecione");
        atualizarPerfil();
        mostrarDialog("perfilRelatorio");
    }

    function atualizarLote() {
        const form = $id("formLoteRelatorio");
        const campos = form.elements;
        const lote = opcoes.lotes.find(item => item.id === campos.existente.value);
        form.dataset.revisao = lote?.revisao ?? 0;
        campos.nome.value = lote?.nome ?? "";
        configurarExclusaoLote(form, lote);
        campos.dieta.value = lote?.dieta ?? "";
        campos.meta.value = lote?.meta ?? "";
        configurarCampoMeta(form, campos.finalidade.value, "Meta do lote");
    }

    function atualizarOpcoesLote(selecionado = "") {
        const { existente, finalidade } = $id("formLoteRelatorio").elements;
        opcoesSelect(existente, lotesDaFinalidade(finalidade.value), "Novo lote", selecionado);
        atualizarLote();
    }

    function abrirLote() {
        const form = $id("formLoteRelatorio");
        form.reset();
        form.elements.finalidade.value = filtrosAtivos.finalidade;
        atualizarOpcoesLote(filtrosAtivos.lote);
        mostrarDialog("loteRelatorio");
    }

    function atualizarDatasLancamento() {
        const { alvo, data, escopo, fornecido } = $id("formLancamentoRelatorio").elements;
        const trato = modoLancamento === "trato";
        const animal = trato && escopo.value === "lote" ? null : opcoes.animais.find(item => item.id === alvo.value);
        const nascimento = animal?.nascimento;
        data.min = !nascimento ? "" : trato ? nascimento :
            new Date(Date.parse(nascimento) + 86400000).toISOString().slice(0, 10);
        data.max = trato && fornecido.value === "" ? "" : vacinacaoDados.hoje();
    }

    function atualizarAlvo() {
        const campos = $id("formLancamentoRelatorio").elements;
        const { finalidade, lote } = filtrosAtivos;
        const paraLote = modoLancamento === "trato" && campos.escopo.value === "lote";
        // Na edição, o destino pode ficar fora do lote usado para consultar o relatório.
        const animais = animaisDaFinalidade(finalidade).filter(animal =>
            registroEmEdicao || !lote || animal.loteId === lote
        );
        const itens = paraLote ? lotesDaFinalidade(finalidade) : rotularAnimais(animais);
        $id("rotuloAlvoRelatorio").textContent = paraLote ? "Lote" : "Animal";
        opcoesSelect(campos.alvo, itens, itens.length ? "Selecione" : "Nenhum cadastro para esta finalidade",
            paraLote ? lote : "");
        atualizarDatasLancamento();
    }

    function abrirLancamento(modo, registro = null) {
        registroEmEdicao = registro;
        const form = $id("formLancamentoRelatorio");
        const campos = form.elements;
        form.reset();
        const { finalidade } = filtrosAtivos;
        modoLancamento = modo === "trato" ? "trato" : finalidade;
        const trato = modoLancamento === "trato";
        campos.escopo.disabled = Boolean(registro);
        if (registro && trato) campos.escopo.value = registro.tipo === "trato_lote" ? "lote" : "animal";
        const peso = modoLancamento === "engorda";
        $id("campoEscopoRelatorio").hidden = !trato;
        $id("campoPlanejadoRelatorio").hidden = !trato;
        $id("campoFornecidoRelatorio").hidden = !trato;
        $id("campoDataLancamentoRelatorio").hidden = peso;
        $id("campoObservacaoRelatorio").hidden = peso;
        $id("campoValorRelatorio").hidden = trato || peso;
        campos.data.required = !peso;
        campos.data.value = vacinacaoDados.hoje();
        campos.valor.required = !trato && !peso;
        campos.valor.step = finalidade === "reprodutor" ? "1" : "0.01";
        campos.valor.max = finalidade === "reprodutor" ? "1000" : "10000";
        campos.planejado.max = campos.fornecido.max = "1000000";
        $id("rotuloValorRelatorio").textContent = finalidade === "leite" ? "Total de leite no dia (L)" : "Total de coberturas no dia";
        $id("instrucoesLancamentoRelatorio").textContent = peso
            ? "Escolha o animal para abrir o histórico e registrar a pesagem."
            : modoLancamento === "leite" ? "Informe um dia em lactação. Para corrigir uma medição, abra a ficha da leiteira e selecione Editar."
            : "Para o mesmo dia e animal ou lote, campos em branco mantêm os valores anteriores. Para limpar um campo, edite o lançamento no histórico.";
        const rotulos = {
            trato: "Registrar trato",
            engorda: "Registrar pesagem",
            leite: "Registrar leite",
            reprodutor: "Registrar coberturas"
        };
        if (modoLancamento === "reprodutor") {
            $id("instrucoesLancamentoRelatorio").textContent = "Informe o total do dia, incluindo as coberturas já registradas em Matrizes. Um novo lançamento atualiza o total desse dia.";
        }
        $id("tituloLancamentoRelatorio").textContent = rotulos[modoLancamento];
        form.querySelector('button[type="submit"]').textContent = peso ? "Abrir histórico" : "Salvar lançamento";
        atualizarAlvo();
        if (registro) {
            $id("tituloLancamentoRelatorio").textContent = "Editar lançamento";
            $id("instrucoesLancamentoRelatorio").textContent = "Confira o destino e a data. A alteração não substituirá outro lançamento existente.";
            campos.alvo.value = registro.alvoId;
            for (const campo of ["data", "valor", "planejado", "fornecido", "observacao"]) {
                campos[campo].value = registro[campo] ?? "";
            }
            atualizarDatasLancamento();
        }
        mostrarDialog("lancamentoRelatorio");
    }

    function numeroOpcional(campo) {
        return campo.value === "" ? null : campo.valueAsNumber;
    }

    async function salvarFormulario(evento, operacao, { erro: tituloErro, regras } = {}) {
        evento.preventDefault();
        const form = evento.currentTarget;
        const dialog = form.closest("dialog");
        const botao = form.querySelector('button[type="submit"]');
        if (botao.disabled || !validarFormulario(form, regras)) return;
        const restaurar = iniciarAcaoBotao(botao, "Salvando…");
        dialog.dataset.enviando = "";
        const campos = form.querySelectorAll("input, select, textarea, button[type=button]");
        for (const campo of campos) campo.inert = true;
        const mensagem = form.querySelector('[role="status"]');
        mensagem.textContent = "Salvando…";
        try {
            const confirmacao = await operacao(form.elements);
            avisarAlteracao();
            dialog.close();
            notificarTexto(confirmacao.titulo, confirmacao.descricao, "sucesso");
            await carregar({ alteracaoSalva: confirmacao });
            if (QualAba() === "Relatório" && !document.querySelector("dialog[open]")) confirmacao.aposSalvar?.();
        } catch (erro) {
            if (erro.campo === "confirmarParentesco") {
                // A consulta precisa restaurar o rótulo do formulário, e não o de gravação.
                restaurar();
                cruzamentoInterface.limparAlerta();
                cruzamentoInterface.conferirCobertura(form);
            }
            sinalizarErro(tituloErro, erro, dialog);
        } finally {
            mensagem.textContent = "";
            delete dialog.dataset.enviando;
            for (const campo of campos) campo.inert = false;
            restaurar();
        }
    }

    async function abrirPesagens(id, botao) {
        if (botao.disabled) return;
        const origem = botao.closest("dialog");
        const restaurar = iniciarAcaoBotao(botao, "Consultando…");
        try {
            // Tanto o detalhe quanto o seletor podem ter dados mais recentes que o Painel.
            if (!await revalidarRebanho(true) || !origem.open || !botao.isConnected) return;
            if (origem.id === "lancamentoRelatorio" && botao.form.elements.alvo.value !== id) return;
        } finally {
            restaurar();
        }
        origem.close();
        const animal = bois.find(item => item.id === id);
        if (!animal) {
            notificarTexto("Ficha indisponível", "O animal saiu do rebanho ativo.", "aviso");
            return carregar();
        }
        animalSelecionado = animal;
        const dialog = $id("linhaDoTempo");
        dialog.addEventListener("close", () => carregar(), { once: true });
        dialog.showModal();
        await linhaDoTempo();
    }

    async function salvarLancamento(evento) {
        if (modoLancamento === "engorda") {
            evento.preventDefault();
            const form = evento.currentTarget;
            if (validarFormulario(form)) {
                await abrirPesagens(form.elements.alvo.value, form.querySelector('[type="submit"]'));
            }
            return;
        }
        const modo = modoLancamento;
        await salvarFormulario(evento, async campos => {
            const alvo = campos.alvo.selectedOptions[0].textContent;
            const dados = {
                tipo: modo === "trato" ? "trato_" + campos.escopo.value : modo,
                alvoId: campos.alvo.value, data: campos.data.value,
                fuso: Intl.DateTimeFormat().resolvedOptions().timeZone,
                valor: numeroOpcional(campos.valor), planejado: numeroOpcional(campos.planejado),
                fornecido: numeroOpcional(campos.fornecido), observacao: campos.observacao.value
            };
            const titulos = { trato: "Trato registrado", leite: "Produção de leite registrada", reprodutor: "Coberturas registradas" };
            const detalhe = modo === "trato"
                ? [dados.planejado === null ? "" : `Planejado: ${medida(dados.planejado, "kg")}`,
                    dados.fornecido === null ? "" : `Fornecido: ${medida(dados.fornecido, "kg")}`].filter(Boolean).join(" · ")
                : medida(dados.valor, modo === "leite" ? "L" : "coberturas");
            const registro = registroEmEdicao;
            if (registro) dados.revisao = registro.revisao;
            await requisitar(registro ? "/registros/" + encodeURIComponent(registro.id) : "/registros", { dados });
            return { titulo: registro ? "Lançamento atualizado" : titulos[modo], descricao: `${alvo} · ${dataExibida(dados.data)} · ${detalhe}.` };
        }, {
            erro: "Erro ao registrar lançamento",
            regras: {
                planejado: campo => {
                    if (!campo.value && !campo.form.elements.fornecido.value && !campo.form.elements.fornecido.validity.badInput) {
                        return "Informe a quantidade planejada ou fornecida em kg.";
                    }
                }
            }
        });
    }

    function descreverMetaDieta({ finalidade, meta, dieta }, lote) {
        const valor = meta ?? lote?.meta;
        const alimento = dieta || lote?.dieta;
        const metaExibida = valor == null ? "Sem meta"
            : `Meta${meta == null ? " do lote" : ""}: ${medida(valor, finalidades[finalidade].meta)}`;
        const dietaExibida = alimento ? `Dieta${dieta ? "" : " do lote"}: ${alimento}` : "Sem dieta cadastrada";
        return `${metaExibida} · ${dietaExibida}`;
    }

    function iniciar() {
        const form = $id("filtrosRelatorio");
        const { finalidade, inicio, fim } = form.elements;
        const hoje = vacinacaoDados.hoje();
        inicio.value = new Date(Date.parse(hoje) - 29 * 86_400_000).toISOString().slice(0, 10);
        fim.value = hoje;

        form.addEventListener("submit", evento => {
            evento.preventDefault();
            carregar();
        });
        for (const campo of [inicio, fim]) {
            campo.addEventListener("input", () => invalidarResultado("Aplique o período para atualizar o relatório."));
        }
        finalidade.addEventListener("change", () => {
            atualizarAcoes();
            atualizarLotesDoFiltro();
            carregar();
        });
        form.elements.lote.addEventListener("change", () => carregar());
        $id("recarregarRelatorio").addEventListener("click", () => carregar());
        $id("abrirPerfilRelatorio").addEventListener("click", abrirPerfil);
        $id("abrirLoteRelatorio").addEventListener("click", abrirLote);
        $id("abrirTratoRelatorio").addEventListener("click", () => abrirLancamento("trato"));
        $id("abrirMedicaoRelatorio").addEventListener("click", () => abrirLancamento("desempenho"));
        $id("abrirHistoricoTratoRelatorio").addEventListener("click", abrirHistoricoTrato);
        $id("areaTabelaRelatorio").addEventListener("click", evento => {
            const botao = evento.target.closest("button[data-animal-id]");
            const animal = botao && relatorioAtual?.linhas.find(item => item.id === botao.dataset.animalId);
            if (animal) abrirDetalhe(animal);
        });
        $id("detalheRelatorio").addEventListener("click", acionarRegistro);
        $id("detalheRelatorio").addEventListener("close", () => {
            if ($id("detalheRelatorio").open) return;
            consultaDetalhe?.abort();
            destruirPaginacaoHistoricos();
        });
        for (const dialog of document.querySelectorAll("#Relatório .dialog-relatorio")) {
            const enviando = () => dialog.hasAttribute("data-enviando");
            dialog.addEventListener("cancel", evento => {
                if (enviando()) evento.preventDefault();
            });
            dialog.querySelector("button[command]").addEventListener("click", evento => {
                evento.preventDefault();
                if (!enviando()) dialog.close();
            });
        }

        const perfil = $id("formPerfilRelatorio");
        perfil.elements.animal.addEventListener("change", atualizarPerfil);
        perfil.addEventListener("submit", evento => salvarFormulario(evento, async campos => {
            const animal = opcoes.animais.find(item => item.id === campos.animal.value);
            const lote = opcoes.lotes.find(item => item.id === campos.lote.value);
            const dados = {
                revisao: Number(perfil.dataset.revisao), finalidade: animal.finalidade,
                loteId: campos.lote.value || null, meta: numeroOpcional(campos.meta), dieta: campos.dieta.value.trim()
            };
            await requisitar("/animais/" + encodeURIComponent(animal.id), { dados });
            return {
                titulo: "Perfil de desempenho atualizado",
                descricao: `${animal.nome} (#${animal.identificacao}) · ${lote?.nome ?? "Sem lote"} · ${descreverMetaDieta({ ...dados, finalidade: animal.finalidade }, lote)}.`
            };
        }, { erro: "Erro ao atualizar o perfil de desempenho" }));

        const lote = $id("formLoteRelatorio");
        lote.elements.finalidade.addEventListener("change", () => atualizarOpcoesLote());
        lote.elements.existente.addEventListener("change", atualizarLote);
        lote.addEventListener("submit", evento => salvarFormulario(evento, async campos => {
            const dados = {
                loteId: campos.existente.value || null, finalidade: campos.finalidade.value, nome: campos.nome.value.trim(),
                revisao: campos.existente.value ? Number(lote.dataset.revisao) : undefined,
                dieta: campos.dieta.value.trim(), meta: numeroOpcional(campos.meta)
            };
            const finalidade = campos.finalidade.selectedOptions[0].textContent;
            await requisitar("/lotes", { dados });
            return {
                titulo: dados.loteId ? "Lote de desempenho atualizado" : "Lote de desempenho cadastrado",
                descricao: `${dados.nome} · ${finalidade} · ${descreverMetaDieta(dados)}.`
            };
        }, { erro: "Erro ao salvar o lote de desempenho" }));

        iniciarFiltroTabela();
        lactacaoInterface.iniciar(salvarFormulario, abrirDetalhe);
        matrizesInterface.iniciar({ salvarFormulario, confirmarExclusao, configurarExclusaoLote, aoFalhar: sinalizarErro });
        const lancamento = $id("formLancamentoRelatorio");
        lancamento.elements.escopo.addEventListener("change", atualizarAlvo);
        lancamento.elements.alvo.addEventListener("change", atualizarDatasLancamento);
        lancamento.elements.fornecido.addEventListener("input", atualizarDatasLancamento);
        lancamento.addEventListener("submit", salvarLancamento);
        atualizarAcoes();
    }

    async function abrir(cobertura) {
        if (!iniciado) {
            iniciar();
            iniciado = true;
        }
        if (!cobertura) return carregar();
        const { finalidade, lote, inicio, fim } = $id("filtrosRelatorio").elements;
        finalidade.value = "matriz";
        lote.value = "";
        fim.value = vacinacaoDados.hoje();
        inicio.value = new Date(Date.parse(fim.value) - 29 * 86400000).toISOString().slice(0, 10);
        atualizarAcoes();
        if (await carregar() && QualAba() === "Relatório" && !document.querySelector("dialog[open]")) {
            matrizesInterface.abrirEvento(cobertura.maeId, null, cobertura.paiId, cobertura.tipoEvento);
        }
    }

    function revalidar() {
        // O período digitado só deve ser consultado depois de Aplicar.
        if (consulta && !consulta.signal.aborted) return carregar();
    }

    return { abrir, revalidar };
})();
