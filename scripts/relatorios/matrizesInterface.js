/*
    Agenda, situação e formulários do acompanhamento reprodutivo.
*/
const matrizesInterface = (() => {
    const $id = id => document.getElementById(id);
    const situacoes = {
        semRegistros: "Sem registros",
        aguardandoDiagnostico: "Aguardando diagnóstico",
        prenhezConfirmada: "Prenhez confirmada",
        naoPrenha: "Não prenha",
        partoRegistrado: "Parto registrado"
    };
    let opcoes;
    let dataCorte;
    let consultaDetalhe;
    let matrizOriginal;
    let confirmarExclusao;
    let eventoOriginal;
    let sinalizarErro;
    let matrizesExibidas = new Map();
    let loteExibido;

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    function dataExibida(data) {
        return data ? data.split("-").reverse().join("/") : "—";
    }

    function previsaoExibida(animal) {
        return dataExibida(animal.partoPrevisto) + (animal.previsaoEstimada ? " (estimativa)" : "");
    }

    function nomeEvento(evento) {
        if (evento.tipo === "parto") return "Parto";
        if (evento.tipo === "diagnostico") return "Diagnóstico";
        return evento.metodo === "inseminacao" ? "Inseminação" : "Cobertura";
    }

    function selecionar(campo, itens, rotulo, valor = "") {
        const ordenados = [...itens].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        campo.replaceChildren(new Option(rotulo, ""), ...ordenados.map(item =>
            new Option(item.identificacao ? item.nome + " · " + item.identificacao : item.nome, item.id)
        ));
        campo.value = itens.some(item => item.id === valor) ? valor : "";
    }

    function botaoAnimal(animal) {
        const botao = elemento("button", animal.nome, "relatorio-link");
        botao.type = "button";
        botao.dataset.matrizId = animal.id;
        return botao;
    }

    function renderizar(resultado, filtros, dados) {
        opcoes = dados;
        dataCorte = filtros.fim;
        const { linhas, totais, agenda, partosPrevistos } = resultado;
        matrizesExibidas = new Map(linhas.map(animal => [animal.id, animal]));
        $id("abrirEventoMatrizes").disabled = !opcoes.matrizes.length;
        $id("abrirVinculoMatrizes").disabled = !opcoes.matrizes.length;
        $id("dataSituacaoMatrizes").textContent = "Situação em " + dataExibida(dataCorte) + ". Selecione uma matriz para ver o histórico.";
        $id("resumoMatrizes").textContent = [
            totais.cobertura + " coberturas e inseminações",
            totais.diagnostico + (totais.diagnostico === 1 ? " diagnóstico" : " diagnósticos"),
            totais.parto + (totais.parto === 1 ? " parto" : " partos")
        ].join(" · ") + " no período";
        $id("periodoAgendaMatrizes").textContent = dataExibida(agenda.inicio) + " a " + dataExibida(agenda.fim);
        $id("vazioAgendaMatrizes").hidden = partosPrevistos.length > 0;
        $id("agendaMatrizes").replaceChildren(...partosPrevistos.map(animal => {
            const item = document.createElement("li");
            const data = elemento("time", previsaoExibida(animal));
            data.dateTime = animal.partoPrevisto;
            item.append(data, botaoAnimal(animal));
            if (animal.identificacao) item.append(elemento("small", animal.identificacao));
            return item;
        }));

        const vazio = $id("vazioTabelaMatrizes");
        vazio.hidden = linhas.length > 0;
        vazio.textContent = filtros.lote ? "Nenhuma matriz vinculada a este lote."
            : "Cadastre uma matriz ou ative o acompanhamento reprodutivo na ficha de uma leiteira.";
        $id("tabelaMatrizes").hidden = !linhas.length;
        const ordenadas = [...linhas].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
        $id("conteudoMatrizesRelatorio").hidden = false;
        const manterPagina = loteExibido === filtros.lote;
        loteExibido = filtros.lote;
        const linhasTabela = ordenadas.map(animal => {
            const linha = document.createElement("tr");
            const matriz = document.createElement("td");
            matriz.append(botaoAnimal(animal));
            const dadosFicha = [animal.identificacao, racaExibida(animal)].filter(Boolean).join(" · ");
            if (dadosFicha) matriz.append(elemento("small", dadosFicha));

            const situacao = document.createElement("td");
            const selo = elemento("span", situacoes[animal.situacao], "relatorio-situacao-matriz");
            selo.dataset.situacao = animal.situacao;
            situacao.append(selo);
            if (animal.lactacao) situacao.append(elemento("small", lactacaoInterface.descrever(animal.lactacao)));

            const ultimo = animal.ultimoEvento;
            const evento = elemento("td", ultimo ? nomeEvento(ultimo) : "—", "relatorio-coluna-secundaria");
            if (ultimo) evento.append(elemento("small", dataExibida(ultimo.data)));
            linha.append(matriz, situacao, evento, elemento("td", previsaoExibida(animal)));
            return linha;
        });
        atualizarTabelaPaginada("tabelaSituacaoMatrizes", tabela => {
            tabela.tBodies[0].replaceChildren(...linhasTabela);
            return linhasTabela.length > 0;
        }, { manterPagina, sortable: false });
    }

    function descreverEvento(evento) {
        const detalhes = [];
        if (evento.tipo === "diagnostico") {
            detalhes.push(situacoes[evento.resultado === "confirmada" ? "prenhezConfirmada" : "naoPrenha"]);
        }
        if (evento.partoPrevisto) detalhes.push("Parto previsto para " + dataExibida(evento.partoPrevisto));
        if (evento.crias != null) detalhes.push(evento.crias + (evento.crias === 1 ? " cria" : " crias"));
        if (evento.criasVinculadas) {
            detalhes.push(evento.criasVinculadas === 1 ? "1 ficha vinculada" : evento.criasVinculadas + " fichas vinculadas");
        }
        if (evento.reprodutor) detalhes.push((evento.metodo === "inseminacao" ? "Doador " : "Reprodutor ") + evento.reprodutor);
        if (evento.observacao) detalhes.push(evento.observacao);
        return detalhes.join(" · ");
    }

    function botaoCria(animal, parto, eventos, dialog) {
        const completo = parto.crias != null && parto.criasVinculadas >= parto.crias;
        const botao = elemento("button", completo ? "Crias já registradas" : "Cadastrar bezerro", "relatorio-link");
        botao.type = "button";
        botao.disabled = completo;
        botao.onclick = () => {
            dialog.close();
            geneticaInterface.cadastrarCria(animal.id, parto.data, geneticaDados.sugerirPai(eventos, parto), parto.id);
        };
        return botao;
    }

    async function abrirDetalhe(animal, ate = dataCorte) {
        const dialog = $id("detalheMatrizes");
        const descricao = $id("descricaoDetalheMatrizes");
        const historico = $id("historicoMatrizes");
        const registrar = $id("registrarEventoNoDetalheMatrizes");
        consultaDetalhe?.abort();
        const controle = new AbortController();
        consultaDetalhe = controle;

        $id("tituloDetalheMatrizes").textContent = animal.nome + " · Linha do tempo reprodutiva";
        descricao.textContent = "Carregando histórico…";
        historico.replaceChildren();
        registrar.hidden = true;
        dialog.showModal();

        try {
            const detalhe = await matrizesDados.detalhe(animal.id, ate, controle.signal);
            if (controle.signal.aborted) return;
            descricao.textContent = situacoes[detalhe.situacao] + " em " + dataExibida(ate) +
                (detalhe.eventos.length ? "." : ". Nenhum evento até essa data.");
            if (detalhe.animal.lactacao) descricao.textContent += " " + lactacaoInterface.descrever(detalhe.animal.lactacao) + ".";
            if (detalhe.partoPrevisto) descricao.textContent += " Parto previsto para " + previsaoExibida(detalhe) + ".";
            historico.replaceChildren(...detalhe.eventos.map(evento => {
                const item = document.createElement("li");
                item.append(elemento("strong", nomeEvento(evento) + " · " + dataExibida(evento.data)));
                const texto = descreverEvento(evento);
                if (texto) item.append(elemento("small", texto));
                const editar = botaoHistorico("Editar evento", "pen");
                editar.setAttribute("aria-label", "Editar " + nomeEvento(evento).toLowerCase() + " de " + dataExibida(evento.data));
                editar.addEventListener("click", () => {
                    dialog.close();
                    abrirEvento(animal.id, evento);
                });
                const excluir = botaoHistorico("Excluir evento", "trash-can", () => confirmarExclusao({
                    dialog, titulo: "Excluir evento", sucesso: "Evento excluído",
                    descricao: `Excluir ${nomeEvento(evento).toLowerCase()} de ${animal.nome} em ${dataExibida(evento.data)}? A situação e a agenda da matriz serão recalculadas.`,
                    executar: () => matrizesDados.removerEvento(animal.id, evento)
                }), true);
                if (evento.criasVinculadas) {
                    excluir.disabled = true;
                    item.append(elemento("small", "Para excluir o parto, confira os vínculos das crias em Genética."));
                }
                const acoes = elemento("div", "", "acoes-historico");
                acoes.append(editar, excluir);
                item.append(acoes);
                if (evento.tipo === "parto" && evento.crias !== 0) {
                    acoes.append(botaoCria(animal, evento, detalhe.eventos, dialog));
                }
                return item;
            }));
            registrar.onclick = () => {
                dialog.close();
                abrirEvento(animal.id);
            };
            registrar.hidden = false;
        } catch (erro) {
            if (controle.signal.aborted) return;
            descricao.textContent = "";
            sinalizarErro("Erro ao carregar a linha do tempo", erro, dialog);
        }
    }

    function selecionarReprodutor(metodo, valor) {
        const campo = $id("formEventoMatrizes").elements.reprodutor;
        const inseminacao = metodo === "inseminacao";
        const lista = [...opcoes.reprodutores];
        if (inseminacao) lista.push(...opcoes.doadoresExternos);
        if (eventoOriginal?.metodo === metodo && eventoOriginal.reprodutorId &&
            !lista.some(item => item.id === eventoOriginal.reprodutorId)) {
            lista.push({ id: eventoOriginal.reprodutorId, nome: eventoOriginal.reprodutor + " · Histórico" });
        }
        $id("campoReprodutorMatrizes").querySelector("span").textContent =
            inseminacao ? "Doador do sêmen (opcional)" : "Reprodutor (opcional)";
        selecionar(campo, lista, inseminacao ? "Sem doador vinculado" : "Sem reprodutor vinculado", valor);
        if (inseminacao) campo.add(new Option("+ Cadastrar doador externo", "novo"));
    }

    async function atualizarCamposEvento(evento) {
        const { tipo, metodo, resultado, data, partoPrevisto } = $id("formEventoMatrizes").elements;
        const reprodutor = $id("formEventoMatrizes").elements.reprodutor;
        if (evento?.target === metodo) selecionarReprodutor(metodo.value, reprodutor.value);
        const novo = $id("novoDoadorMatrizes");
        novo.disabled = novo.hidden = tipo.value !== "cobertura" || reprodutor.value !== "novo";
        const campos = {
            Metodo: tipo.value === "cobertura",
            Reprodutor: tipo.value === "cobertura",
            Resultado: tipo.value === "diagnostico",
            Previsao: tipo.value === "diagnostico" && resultado.value === "confirmada",
            Crias: tipo.value === "parto"
        };
        for (const [campo, visivel] of Object.entries(campos)) {
            const rotulo = $id("campo" + campo + "Matrizes");
            rotulo.hidden = !visivel;
            rotulo.querySelector("input, select").disabled = !visivel;
        }
        const aviso = $id("avisoTransferencia");
        const destino = $id("formEventoMatrizes").elements.matriz;
        const transferir = matrizOriginal && destino.value && destino.value !== matrizOriginal;
        const vinculado = Boolean(eventoOriginal?.criasVinculadas);
        destino.disabled = tipo.disabled = data.disabled = vinculado;
        aviso.hidden = !transferir && !vinculado;
        if (vinculado) {
            aviso.textContent = "O parto tem crias vinculadas. A matriz, o tipo e a data estão protegidos.";
        } else if (transferir) {
            const origem = opcoes.matrizes.find(item => item.id === matrizOriginal);
            aviso.textContent = `Ao salvar, o evento sairá de ${origem.nome} e passará para ${destino.selectedOptions[0].textContent}.`;
        }
        partoPrevisto.min = data.value;
        const form = $id("formEventoMatrizes");
        await cruzamentoInterface.conferirCobertura(form);
        const salvar = form.querySelector("[type=submit]");
        if (!salvar.disabled) salvar.textContent = transferir ? "Transferir evento" : "Salvar evento";
    }

    function abrirEvento(matriz = "", evento, paiId, tipo = "cobertura") {
        const form = $id("formEventoMatrizes");
        form.reset();
        const campos = form.elements;
        matrizOriginal = evento ? matriz : null;
        selecionar(campos.matriz, opcoes.matrizes, "Selecione a matriz", matriz);
        eventoOriginal = evento;
        campos.data.max = vacinacaoDados.hoje();
        campos.data.value = evento?.data ?? campos.data.max;
        campos.tipo.value = evento?.tipo ?? tipo;
        const externo = opcoes.doadoresExternos.some(item => item.id === paiId);
        campos.metodo.value = evento?.metodo ?? (externo ? "inseminacao" : "cobertura");
        selecionarReprodutor(campos.metodo.value, evento?.reprodutorId || paiId);
        campos.resultado.value = evento?.resultado ?? "confirmada";
        campos.partoPrevisto.value = evento?.partoPrevisto ?? "";
        campos.crias.required = Boolean(evento?.criasVinculadas && evento.crias != null);
        $id("campoCriasMatrizes").querySelector("span").textContent = campos.crias.required
            ? "Quantidade de crias" : "Quantidade de crias (opcional)";
        campos.crias.min = evento?.criasVinculadas ?? 0;
        campos.crias.value = evento?.crias ?? "";
        campos.observacao.value = evento?.observacao ?? "";
        $id("tituloEventoMatrizes").textContent = eventoOriginal ? "Editar evento reprodutivo" : "Registrar evento reprodutivo";
        cruzamentoInterface.limparAlerta();
        atualizarCamposEvento();
        $id("eventoMatrizes").showModal();
    }

    async function salvarEvento(campos) {
        const matriz = campos.matriz.selectedOptions[0].textContent;
        const id = campos.matriz.value;
        const editando = Boolean(eventoOriginal);
        const novo = !$id("novoDoadorMatrizes").disabled;
        const { evento } = await matrizesDados.salvarEvento(matrizOriginal || id, eventoOriginal?.id, {
            matrizId: id, revisao: eventoOriginal?.revisao,
            tipo: campos.tipo.value,
            data: campos.data.value,
            metodo: campos.metodo.disabled ? null : campos.metodo.value,
            confirmarParentesco: !campos.confirmarParentesco.disabled && campos.confirmarParentesco.checked,
            reprodutorId: campos.reprodutor.disabled || novo ? null : campos.reprodutor.value || null,
            doadorExterno: novo ? {
                nome: campos.nomeDoador.value, central: campos.centralDoador.value, registro: campos.registroDoador.value
            } : null,
            resultado: campos.resultado.disabled ? null : campos.resultado.value,
            partoPrevisto: campos.partoPrevisto.disabled ? null : campos.partoPrevisto.value || null,
            crias: campos.crias.disabled || !campos.crias.value ? null : campos.crias.valueAsNumber,
            observacao: campos.observacao.value
        });
        const contexto = [matriz, nomeEvento(evento), dataExibida(evento.data),
            descreverEvento({ ...evento, observacao: "" })].filter(Boolean);
        return {
            titulo: editando ? "Evento reprodutivo atualizado" : "Evento reprodutivo registrado",
            descricao: contexto.join(" · ") + ".",
            aposSalvar: evento.tipo === "parto" && evento.crias !== 0
                ? () => abrirDetalhe({ id, nome: matriz }, evento.data) : null
        };
    }

    function atualizarVinculo() {
        const form = $id("formVinculoMatrizes");
        const { matriz, lote } = form.elements;
        const animal = opcoes.matrizes.find(item => item.id === matriz.value);
        form.dataset.revisao = animal?.revisaoLote ?? 0;
        selecionar(lote, opcoes.lotes, "Sem lote", animal?.loteId);
    }

    function iniciar({ salvarFormulario, aoFalhar, confirmarExclusao: excluir, configurarExclusaoLote }) {
        sinalizarErro = aoFalhar;
        confirmarExclusao = excluir;
        $id("conteudoMatrizesRelatorio").addEventListener("click", evento => {
            const botao = evento.target.closest("button[data-matriz-id]");
            const animal = botao && matrizesExibidas.get(botao.dataset.matrizId);
            if (animal) abrirDetalhe(animal);
        });
        $id("detalheMatrizes").addEventListener("close", () => consultaDetalhe?.abort());
        $id("abrirEventoMatrizes").addEventListener("click", () => abrirEvento());
        const loteForm = $id("formLoteMatrizes");
        const loteSelecionado = () => opcoes.lotes.find(item => item.id === loteForm.elements.existente.value);
        function preencherLote() {
            const lote = loteSelecionado();
            loteForm.dataset.revisao = lote?.revisao ?? 0;
            loteForm.elements.nome.value = lote?.nome ?? "";
            configurarExclusaoLote(loteForm, lote);
        }
        loteForm.elements.existente.addEventListener("change", preencherLote);
        $id("abrirLoteMatrizes").addEventListener("click", () => {
            selecionar(loteForm.elements.existente, opcoes.lotes, "Novo lote", $id("filtrosRelatorio").elements.lote.value);
            preencherLote();
            $id("loteMatrizes").showModal();
        });
        $id("abrirVinculoMatrizes").addEventListener("click", () => {
            const { matriz } = $id("formVinculoMatrizes").elements;
            selecionar(matriz, opcoes.matrizes, "Selecione a matriz");
            atualizarVinculo();
            $id("vinculoMatrizes").showModal();
        });

        const evento = $id("formEventoMatrizes");
        $id("eventoMatrizes").addEventListener("close", () => {
            if (!$id("eventoMatrizes").open) cruzamentoInterface.limparAlerta();
        });
        evento.addEventListener("change", atualizarCamposEvento);
        evento.addEventListener("submit", item => {
            if (!cruzamentoInterface.podeSalvar(evento)) {
                item.preventDefault();
                return;
            }
            salvarFormulario(item, salvarEvento, { erro: "Erro ao salvar o evento reprodutivo" });
        });
        $id("formLoteMatrizes").addEventListener("submit", item => salvarFormulario(item, async campos => {
            const nome = campos.nome.value.trim();
            const lote = loteSelecionado();
            if (lote) {
                await relatorioDados.requisitar("/lotes", { dados: {
                    nome, finalidade: "matriz", loteId: lote.id, revisao: Number(loteForm.dataset.revisao)
                } });
            } else {
                await matrizesDados.cadastrarLote(nome);
            }
            return { titulo: lote ? "Lote reprodutivo atualizado" : "Lote reprodutivo cadastrado",
                descricao: `“${nome}” está disponível para vincular matrizes.` };
        }, { erro: "Erro ao salvar o lote reprodutivo" }));
        const vinculo = $id("formVinculoMatrizes");
        vinculo.elements.matriz.addEventListener("change", atualizarVinculo);
        vinculo.addEventListener("submit", item => salvarFormulario(item, async campos => {
            const matriz = campos.matriz.selectedOptions[0].textContent;
            const loteId = campos.lote.value || null;
            const lote = campos.lote.selectedOptions[0].textContent;
            await matrizesDados.vincularLote(campos.matriz.value, loteId, Number(vinculo.dataset.revisao));
            return {
                titulo: loteId ? "Lote da matriz atualizado" : "Vínculo reprodutivo removido",
                descricao: loteId ? `${matriz} está no lote “${lote}”.` : `${matriz} ficou sem lote reprodutivo.`
            };
        }, { erro: "Erro ao alterar o lote da matriz" }));
    }

    return { iniciar, renderizar, abrirEvento, situacoes };
})();
