/*
    Tabelas, cards e dialogs da aba Vacinação.
*/
const vacinacaoInterface = (() => {
    const aba = "Vacinação";
    const componentes = [
        "abrirCadastroVacina", "catalogoVacinacao", "imgVacinacao",
        "abrirCadastroLote", "lotesVacinacao", "controleVacinacao"
    ];
    let dados;
    let detalhes;
    let registroSelecionado;
    let dataExibida;
    let carregamento;
    let leituraDisponivel = false;
    let enviando = false;
    let inicializada = false;

    // Busca os elementos associados à aba pelo identificador do HTML.
    function elemento(id) {
        return document.getElementById(id);
    }

    // Cria um elemento usando texto para os valores que vieram dos cadastros.
    function criarElemento(tag, texto, classe) {
        const no = document.createElement(tag);
        if (texto !== undefined) no.textContent = texto;
        if (classe) no.className = classe;
        return no;
    }

    // Cria os botões usados nos links de animal, filtros e ações das doses.
    function criarBotao(texto, classe) {
        const botao = criarElemento("button", texto, classe);
        botao.type = "button";
        return botao;
    }

    // Monta uma linha aceitando textos e elementos interativos nas células.
    function criarLinha(...valores) {
        const linha = criarElemento("tr");
        for (const valor of valores) {
            const celula = criarElemento("td");
            celula.append(valor);
            linha.append(celula);
        }
        return linha;
    }

    // Recria a paginação com os dados atuais e mantém a página enquanto ela existir.
    function preencherTabela(id, linhas, mensagem, manterPagina = true) {
        atualizarTabelaPaginada(id, tabela => {
            if (!linhas.length) {
                const linha = criarLinha(mensagem);
                linha.firstElementChild.colSpan = tabela.tHead.rows[0].cells.length;
                linha.classList.add("linha-vacinacao-vazia");
                tabela.tBodies[0].replaceChildren(linha);
                return false;
            }
            tabela.tBodies[0].replaceChildren(...linhas);
            return true;
        }, { manterPagina });
    }

    // Agrupa as aplicações por animal ou lote para renderizar o histórico e seus totais.
    function agruparAplicacoes(campo) {
        const grupos = new Map();
        for (const aplicacao of dados.aplicacoes) {
            const chave = aplicacao[campo];
            if (!grupos.has(chave)) grupos.set(chave, []);
            grupos.get(chave).push(aplicacao);
        }
        return grupos;
    }

    // Reaproveita o efeito dos cards originais ao abrir a aba.
    function mostrarCards(animar) {
        const totais = vacinacaoDados.obterResumo().totais;
        const cards = Object.entries(vacinacaoDados.status).map(([status, estilo]) => {
            const card = criarElemento("div", undefined, animar ? "card-resumo" : "");
            const simbolo = criarElemento("p");
            const fundo = criarElemento("span", undefined, estilo.classe);
            const icone = criarElemento("i", undefined, estilo.icone);
            icone.setAttribute("aria-hidden", "true");
            fundo.append(icone);
            simbolo.append(fundo);

            const texto = criarElemento("section");
            texto.append(criarElemento("h1", totais[status]), criarElemento("p", status));
            card.append(simbolo, texto);
            return card;
        });

        elemento("resumoVacinação").replaceChildren(...cards);
        if (animar) mostraDivAtrasado(cards, 200);
    }

    // Atualiza o catálogo com as vacinas cadastradas pelo produtor.
    function mostrarVacinas() {
        const linhas = dados.vacinas.filter(vacina => vacina.ativo !== false).map(vacina => {
            const nome = criarBotaoCadastro(vacina.nome);
            const linha = criarLinha(nome, vacina.fabricante || "—", vacina.doenca_alvo || "—", vacina.observacoes || "—");
            linha.dataset.vacinaId = vacina._id;
            return linha;
        });
        preencherTabela("tabelaCatalogoVacinas", linhas, "Nenhuma vacina cadastrada.");
    }

    // Mantém os menus das linhas acessíveis pelo botão com o nome do registro.
    function criarBotaoCadastro(nome) {
        const botao = criarBotao(nome, "link-vacinacao");
        botao.setAttribute("aria-haspopup", "true");
        return botao;
    }

    // Mostra os lotes e resume quantas doses já foram feitas em relação ao planejamento.
    function mostrarLotes() {
        const vacinas = new Map(dados.vacinas.map(vacina => [vacina._id, vacina.nome]));
        const grupos = agruparAplicacoes("lote_vacinacao_id");
        const linhas = dados.lotes.filter(lote => lote.ativo !== false).map(lote => {
            const aplicacoes = grupos.get(lote._id) || [];
            const { aplicadas, previstas } = vacinacaoDados.resumoLote(lote, aplicacoes);
            const botao = criarBotaoCadastro(lote.nome);

            const linha = criarLinha(
                botao,
                vacinas.get(lote.vacina_id) || "—",
                lote.animais_ids.length.toString(),
                lote.quantidade_doses.toString(),
                lote.intervalo_dias ? `${lote.intervalo_dias} dias` : "—",
                `${aplicadas} de ${previstas}`
            );
            linha.dataset.loteId = lote._id;
            return linha;
        });
        preencherTabela("tabelaLotesVacinacao", linhas, "Nenhum lote cadastrado.");
    }

    // Usa o cadastro atual e acrescenta a identificação histórica de animais removidos.
    function listarAnimaisComHistorico() {
        const animais = new Map(dados.animais.map(boi => [boi.id, boi]));
        for (const aplicacao of dados.aplicacoes) {
            if (!animais.has(aplicacao.boi_id)) {
                animais.set(aplicacao.boi_id, {
                    id: aplicacao.boi_id,
                    nome: `${aplicacao.boi_nome} (removido)`,
                    ID: aplicacao.boi_identificacao,
                    removido: true
                });
            }
        }
        return animais;
    }

    // Monta os quatro filtros de status e a próxima data pendente de cada animal.
    function mostrarAnimais(manterPagina = true) {
        const grupos = agruparAplicacoes("boi_id");
        const animais = [...listarAnimaisComHistorico().values()];
        const animaisExibidos = Filtrar(animais, filtrosPorAba.get(aba));

        const linhas = animaisExibidos.map(boi => {
            const aplicacoes = grupos.get(boi.id) || [];
            const totais = vacinacaoDados.contarStatus(aplicacoes, dataExibida);
            const proxima = aplicacoes.find(vacinacaoDados.estaEmAberto);
            const nome = criarBotao(`${boi.nome} · #${boi.ID}`, "link-vacinacao");
            const filtros = criarElemento("div", undefined, "status-vacinacao-animal");

            for (const [status, estilo] of Object.entries(vacinacaoDados.status)) {
                const botao = criarBotao(`${status} (${totais[status]})`, `status-vacinacao ${estilo.classe}`);
                botao.dataset.status = status;
                botao.setAttribute("aria-label", `${boi.nome}: ${status} (${totais[status]})`);
                filtros.append(botao);
            }

            const linha = criarLinha(nome, racaExibida(boi) || "—", boi.tipo || "—", filtros, vacinacaoDados.formatarData(proxima?.data_prevista));
            linha.dataset.boiId = boi.id;
            linha.lastElementChild.dataset.order = proxima?.data_prevista || "";
            return linha;
        });
        const mensagem = animais.length ? "Nenhum animal corresponde aos filtros." : "Cadastre um animal para começar a acompanhar as aplicações.";
        preencherTabela("tableVacina", linhas, mensagem, manterPagina);
    }

    // Abre o histórico completo de um animal, o filtro de um status ou as aplicações de um lote.
    function abrirDetalhes(filtro) {
        detalhes = filtro;
        elemento("detalhesVacinacao").showModal();
        mostrarDetalhes(false);
    }

    // Preenche o histórico com o filtro selecionado e os controles das doses em aberto.
    function mostrarDetalhes(manterPagina = true) {
        const animais = listarAnimaisComHistorico();
        const lotes = new Map(dados.lotes.map(lote => [lote._id, lote]));
        const vacinas = new Map(dados.vacinas.map(vacina => [vacina._id, vacina.nome]));
        const titulo = detalhes.boiId ? animais.get(detalhes.boiId)?.nome : lotes.get(detalhes.loteId)?.nome;

        const aplicacoes = dados.aplicacoes.filter(aplicacao => {
            if (detalhes.boiId && aplicacao.boi_id !== detalhes.boiId) return false;
            if (detalhes.loteId && aplicacao.lote_vacinacao_id !== detalhes.loteId) return false;
            return !detalhes.status || vacinacaoDados.statusDaAplicacao(aplicacao, dataExibida) === detalhes.status;
        });

        const linhas = aplicacoes.map(aplicacao => {
            const boi = animais.get(aplicacao.boi_id);
            const lote = lotes.get(aplicacao.lote_vacinacao_id);
            const vacina = aplicacao.vacina_aplicada?.nome ?? vacinas.get(lote?.vacina_id) ?? "—";
            const status = vacinacaoDados.statusDaAplicacao(aplicacao, dataExibida);
            const classe = vacinacaoDados.status[status]?.classe || "span-cinza";
            const emAberto = vacinacaoDados.estaEmAberto(aplicacao);
            const acoes = criarElemento("div", undefined, "acoes-dose-vacinacao");

            const linha = criarLinha(
                `${boi.nome} · #${boi.ID}`,
                vacina,
                lote?.nome || "—",
                `${aplicacao.numero_dose} de ${lote?.quantidade_doses || "—"}`,
                vacinacaoDados.formatarData(aplicacao.data_prevista),
                vacinacaoDados.formatarData(aplicacao.data_aplicacao),
                criarElemento("span", status, `status-vacinacao ${classe}`),
                emAberto ? acoes : "—"
            );
            if (aplicacao.vacina_aplicada?.fabricante) {
                linha.cells[1].title = aplicacao.vacina_aplicada.fabricante;
            }
            linha.cells[4].dataset.order = aplicacao.data_prevista;
            linha.cells[5].dataset.order = aplicacao.data_aplicacao || "";

            if (emAberto) {
                linha.dataset.aplicacaoId = aplicacao._id;
                linha.dataset.resumoDose = `${boi.nome} · ${vacina} · Dose ${aplicacao.numero_dose}`;
                const registrar = criarBotao("Registrar aplicação", "link-vacinacao");
                registrar.dataset.campoAplicacao = "data_aplicacao";
                const reagendar = criarBotao("Reagendar", "link-vacinacao");
                reagendar.dataset.campoAplicacao = "data_prevista";
                acoes.append(registrar, reagendar);
            }

            return linha;
        });

        elemento("tituloDetalhesVacinacao").textContent = titulo ? `Aplicações de ${titulo}` : "Aplicações";
        const quantidade = `${aplicacoes.length} ${aplicacoes.length === 1 ? "aplicação" : "aplicações"}`;
        const resumo = elemento("resumoDetalhesVacinacao");
        if (detalhes.loteId) {
            const doses = vacinacaoDados.resumoLote(lotes.get(detalhes.loteId), aplicacoes);
            resumo.textContent = [
                `Previstas: ${doses.previstas}`, `Aplicadas: ${doses.aplicadas}`,
                `Em aberto: ${doses.abertas}`, `Aguardando dose anterior: ${doses.aguardando}`,
                doses.canceladas ? `Canceladas: ${doses.canceladas}` : ""
            ].filter(Boolean).join(" · ") + ". A próxima dose entra na tabela após a confirmação da anterior.";
        } else {
            resumo.textContent = detalhes.status ? `${detalhes.status} · ${quantidade}` : quantidade;
        }
        preencherTabela("tabelaDetalhesVacinacao", linhas, "Nenhuma aplicação encontrada.", manterPagina);
    }

    // Trata os cliques na aba porque a biblioteca recria as linhas ao trocar de página.
    function acionarLinha(evento) {
        if (!leituraDisponivel || enviando) return;

        const linha = evento.target.closest("tbody tr");
        if (!linha) return;

        const { boiId, loteId, vacinaId, aplicacaoId, resumoDose } = linha.dataset;
        const botao = evento.target.closest("button");
        const campo = botao?.dataset.campoAplicacao;

        if (boiId) {
            abrirDetalhes({ boiId, status: botao?.dataset.status });
        } else if (vacinaId || loteId) {
            abrirMenuCadastro(vacinaId ? "vacinas" : "lotes", vacinaId || loteId, evento);
        } else if (aplicacaoId && campo) {
            const aplicacao = dados.aplicacoes.find(dose => dose._id === aplicacaoId);
            if (aplicacao) abrirEdicaoAplicacao(aplicacao, campo, resumoDose);
        }
    }

    // Posiciona o menu contextual perto da linha e ajusta sua posição nas bordas da tela.
    function abrirMenuCadastro(tipo, id, evento) {
        const registro = dados[tipo].find(item => item._id === id && item.ativo !== false);
        if (!registro) return;

        registroSelecionado = { tipo, registro };
        const vacina = tipo === "vacinas";
        const menu = elemento("menuAcoesVacinacao");
        const editar = elemento("editarCadastroVacinacao");
        editar.querySelector("span").textContent = vacina ? "Editar Vacina" : "Editar Lote";
        elemento("excluirCadastroVacinacao").querySelector("span").textContent = vacina ? "Excluir Vacina" : "Excluir Lote";
        elemento("verAplicacoesLote").hidden = vacina;

        menu.showPopover();
        const origem = evento.target.getBoundingClientRect();
        const x = evento.detail ? evento.clientX : origem.left;
        const y = evento.detail ? evento.clientY : origem.bottom;
        menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8))}px`;
        menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8))}px`;
        editar.focus();
    }

    // Abre a confirmação de exclusão e informa como o histórico será preservado.
    function confirmarExclusaoCadastro() {
        const { tipo, registro } = registroSelecionado;
        const vacina = tipo === "vacinas";
        const formulario = elemento("formExclusaoVacinacao");
        formulario.dataset.tipo = tipo;
        formulario.dataset.registroId = registro._id;
        formulario.dataset.nomeRegistro = registro.nome;
        formulario.dataset.revisao = registro.revisao ?? 0;
        elemento("tituloExclusaoVacinacao").textContent = vacina ? "Excluir vacina" : "Excluir lote";
        elemento("descricaoExclusaoVacinacao").textContent = vacina
            ? `Excluir “${registro.nome}” do catálogo? Os lotes existentes e suas aplicações continuam disponíveis.`
            : `Excluir “${registro.nome}” da lista de lotes? As aplicações já geradas continuam disponíveis no histórico dos animais.`;
        elemento("confirmarExclusaoVacinacao").showModal();
    }

    // Abre o calendário de confirmação ou reagendamento mantendo o histórico atrás do dialog.
    function abrirEdicaoAplicacao(aplicacao, campo, resumo) {
        const formulario = elemento("formEditarAplicacao");
        const confirmar = campo === "data_aplicacao";
        const hoje = vacinacaoDados.hoje();
        const animal = dados.animais.find(item => item.id === aplicacao.boi_id);
        const anterior = dados.aplicacoes.find(item => item.boi_id === aplicacao.boi_id &&
            item.lote_vacinacao_id === aplicacao.lote_vacinacao_id && item.numero_dose === aplicacao.numero_dose - 1);
        const nascimento = animal?.nascimento || "";
        const ultima = anterior?.data_aplicacao || "";
        formulario.elements.data.min = ultima > nascimento ? ultima : nascimento;
        const lote = dados.lotes.find(item => item._id === aplicacao.lote_vacinacao_id);
        const vacina = dados.vacinas.find(item => item._id === lote?.vacina_id);
        formulario.dataset.vacinaId = vacina?._id ?? "";
        formulario.dataset.revisaoVacina = vacina?.revisao ?? 0;
        formulario.dataset.revisaoAnimal = animal?.revisaoGenetica ?? 0;
        formulario.dataset.revisao = aplicacao.revisao ?? 0;
        formulario.dataset.aplicacaoId = aplicacao._id;
        formulario.dataset.campo = campo;
        formulario.elements.data.value = confirmar ? hoje : aplicacao.data_prevista;
        formulario.elements.data.max = confirmar ? hoje : "";
        elemento("tituloEditarAplicacao").textContent = confirmar ? "Registrar aplicação" : "Reagendar dose";
        elemento("labelDataEditarAplicacao").textContent = confirmar ? "Data da aplicação" : "Nova data prevista";
        elemento("resumoEditarAplicacao").textContent = resumo;
        const botao = formulario.querySelector("[type=submit]");
        botao.textContent = confirmar ? "Confirmar aplicação" : "Salvar data";
        botao.dataset.textoEnvio = confirmar ? "Registrando…" : "Salvando…";
        elemento("editarAplicacaoVacinacao").showModal();
    }

    // Prepara os campos para incluir um cadastro novo ou editar um registro existente.
    function prepararCadastro(formulario, registro) {
        formulario.reset();
        formulario.dataset.revisao = registro?.revisao ?? 0;
        formulario.dataset.edicaoId = registro?._id || "";
        formulario.dataset.cadastroId = registro ? "" : vacinacaoDados.gerarIdCadastro();
        const botao = formulario.querySelector("[type=submit]");
        botao.dataset.textoEnvio = registro ? "Salvando…" : "Cadastrando…";
    }

    // Reaproveita o dialog original para editar os quatro campos da ficha da vacina.
    function abrirCadastroVacina(vacina) {
        const formulario = elemento("formCadastroVacina");
        prepararCadastro(formulario, vacina);
        const titulo = vacina ? "Editar Vacina" : "Cadastrar Vacina";
        elemento("tituloCadastroVacina").querySelector("span").textContent = titulo;
        formulario.querySelector("[type=submit]").textContent = vacina ? "Salvar alterações" : titulo;
        if (vacina) {
            for (const campo of ["nome", "fabricante", "doenca_alvo", "observacoes"]) {
                formulario.elements[campo].value = vacina[campo] || "";
            }
        }
        elemento("cadastroVacina").showModal();
    }

    // Atualiza a disponibilidade do intervalo quando o lote tem uma única dose.
    function atualizarIntervalo() {
        const formulario = elemento("formCadastroLote");
        formulario.elements.intervalo_dias.disabled = formulario.elements.quantidade_doses.valueAsNumber <= 1;
    }

    // Atualiza a quantidade de animais marcados, incluindo os que a busca está ocultando.
    function atualizarSelecaoAnimais() {
        const selecionados = elemento("opcoesAnimaisLote").querySelectorAll(":checked");
        const quantidade = selecionados.length;
        let inicio = "";
        for (const caixa of selecionados) {
            if (!caixa.disabled && caixa.dataset.nascimento > inicio) inicio = caixa.dataset.nascimento;
        }
        elemento("formCadastroLote").elements.data_primeira_dose.min = inicio;
        elemento("selecaoAnimaisLote").textContent = `${quantidade} ${quantidade === 1 ? "animal selecionado" : "animais selecionados"}`;
    }

    // Filtra as opções sem remover as caixas já marcadas pelo produtor.
    function buscarAnimaisLote() {
        const busca = elemento("buscarAnimalLote").value.trim().toLocaleLowerCase("pt-BR");
        for (const opcao of elemento("opcoesAnimaisLote").children) {
            opcao.hidden = !opcao.textContent.toLocaleLowerCase("pt-BR").includes(busca);
        }
    }

    // Preenche o planejamento e preserva os vínculos que já têm aplicações geradas.
    function abrirCadastroLote(lote) {
        const formulario = elemento("formCadastroLote");
        prepararCadastro(formulario, lote);
        const titulo = lote ? "Editar Lote" : "Cadastrar Lote";
        elemento("tituloCadastroLote").querySelector("span").textContent = titulo;
        formulario.querySelector("[type=submit]").textContent = lote ? "Salvar alterações" : titulo;
        elemento("ajudaEdicaoLote").hidden = !lote;

        const dosesLote = dados.aplicacoes.filter(dose => dose.lote_vacinacao_id === lote?._id);
        const doses = formulario.elements.quantidade_doses;
        doses.min = dosesLote.reduce((maior, dose) => Math.max(maior, dose.numero_dose), 1);
        const opcoes = dados.vacinas.filter(vacina => vacina.ativo !== false || vacina._id === lote?.vacina_id)
            .map(vacina => new Option(vacina.nome, vacina._id));

        formulario.elements.vacina_id.replaceChildren(new Option("Selecione a vacina", ""), ...opcoes);
        formulario.elements.vacina_id.disabled = dosesLote.some(dose => dose.data_aplicacao);
        formulario.elements.data_primeira_dose.value = lote?.data_primeira_dose || vacinacaoDados.hoje();
        if (lote) {
            formulario.elements.nome.value = lote.nome;
            formulario.elements.vacina_id.value = lote.vacina_id;
            doses.value = lote.quantidade_doses;
            formulario.elements.intervalo_dias.value = lote.intervalo_dias || "";
        }

        const vinculados = new Set(lote?.animais_ids || []);
        const animais = [...listarAnimaisComHistorico().values()].filter(boi => !boi.removido || vinculados.has(boi.id)).map(boi => {
            const rotulo = criarElemento("label");
            const caixa = criarElemento("input");
            caixa.type = "checkbox";
            caixa.name = "animais_ids";
            caixa.value = boi.id;
            caixa.dataset.nascimento = boi.nascimento || "";
            caixa.checked = vinculados.has(boi.id);
            caixa.disabled = caixa.checked;
            rotulo.append(caixa, `${boi.nome} · #${boi.ID}`);
            return rotulo;
        });

        elemento("opcoesAnimaisLote").replaceChildren(...animais);
        atualizarSelecaoAnimais();
        atualizarIntervalo();
        elemento("cadastroLote").showModal();
    }

    // Reaproveita a notificação do sistema e exibe mensagens da API como texto.
    function notificar(titulo, texto, tipo, dialog = elemento("detalhesVacinacao")) {
        notificarTexto(titulo, texto, tipo, dialog);
    }

    // Mantém as opções de recuperação disponíveis depois que a notificação fecha.
    function mostrarRecuperacao(erro) {
        elemento("recarregarVacinacao").hidden = !erro || erro.status === 401;
        elemento("entrarVacinacao").hidden = erro?.status !== 401;
    }

    // Habilita os cadastros apenas quando os dados estão disponíveis e o envio terminou.
    function atualizarBotoes() {
        const ativo = leituraDisponivel && !enviando;
        const podeCriarLote = ativo && dados.animais.length && dados.vacinas.some(vacina => vacina.ativo !== false);
        elemento("abrirCadastroVacina").disabled = !ativo;
        elemento("abrirCadastroLote").disabled = !podeCriarLote;
    }

    // Atualiza os quatro status, os cadastros e um histórico que já esteja aberto.
    function renderizar(animar = false) {
        elemento("menuAcoesVacinacao").hidePopover();
        dataExibida = vacinacaoDados.hoje();
        mostrarCards(animar);
        mostrarAnimais();
        mostrarVacinas();
        mostrarLotes();
        if (elemento("detalhesVacinacao").open) mostrarDetalhes();
    }

    function ocultarConteudo(oculto) {
        elemento("resumoVacinação").hidden = oculto;
        for (const id of componentes) elemento(id).hidden = oculto;
    }

    // A cascata acompanha os cards sem redimensionar as tabelas durante a paginação.
    function animarComponentes() {
        componentes.forEach((id, indice) => {
            elemento(id).animate([
                { opacity: 0, transform: "translateY(20px)" },
                { transform: "translateY(0)" }
            ], { duration: 300, delay: indice * 100, fill: "backwards" });
        });
    }

    // Compartilha uma única leitura em caso de navegação ou atualização simultânea.
    async function carregarAba(animar, confirmacao) {
        if (carregamento) return carregamento;

        leituraDisponivel = false;
        atualizarBotoes();
        mostrarRecuperacao();
        ocultarConteudo(true);
        const orientacao = elemento("mensagemVacinacao");
        orientacao.textContent = "Carregando vacinação…";
        carregamento = (async () => {
            try {
                dados = await vacinacaoDados.carregar();
                ocultarConteudo(false);
                renderizar(animar);
                if (animar) animarComponentes();
                leituraDisponivel = true;
                orientacao.textContent = !dados.animais.length
                    ? "Sem animais ativos. O histórico de vacinação permanece disponível."
                    : !dados.vacinas.some(vacina => vacina.ativo !== false)
                        ? "Cadastre uma vacina para criar um lote."
                        : "Os totais consideram apenas os animais ativos.";
            } catch (erro) {
                orientacao.textContent = "";
                elemento("detalhesVacinacao").close();
                ocultarConteudo(true);
                dados = null;
                mostrarRecuperacao(erro);
                if (confirmacao && erro.status !== 401) {
                    notificar(confirmacao.titulo,
                        confirmacao.descricao + " Use “Tentar novamente” para atualizar a lista.", "aviso");
                } else {
                    notificar(confirmacao?.titulo ?? "Erro ao carregar a vacinação", erro.message, "erro");
                }
            } finally {
                carregamento = null;
                atualizarBotoes();
            }
        })();
        return carregamento;
    }

    // Impede envios repetidos, preserva entradas em caso de erro e atualiza a aba após salvar.
    function configurarEnvio(idFormulario, tituloErro, salvar, regras = {}) {
        const formulario = elemento(idFormulario);
        const dialog = formulario.closest("dialog");
        const enviar = formulario.querySelector("[type=submit]");
        const botoesFechar = dialog.querySelectorAll("[data-fechar-vacinacao]");

        dialog.addEventListener("cancel", evento => {
            if (enviar.disabled) evento.preventDefault();
        });

        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();
            if (enviando || !leituraDisponivel || !validarFormulario(formulario, regras)) return;

            enviando = true;
            const restaurar = iniciarAcaoBotao(enviar, enviar.dataset.textoEnvio);
            for (const fechar of botoesFechar) fechar.disabled = true;
            formulario.setAttribute("aria-busy", "true");
            atualizarBotoes();
            try {
                const confirmacao = await salvar(formulario);
                dialog.close();
                notificar(confirmacao.titulo, confirmacao.descricao, "sucesso");
                await carregarAba(false, confirmacao);
            } catch (erro) {
                if (erro.status === 401) mostrarRecuperacao(erro);
                notificarErroFormulario(formulario, tituloErro, erro,
                    { animais_ids: "buscarAnimal", data_aplicacao: "data", data_prevista: "data" });
            } finally {
                enviando = false;
                restaurar();
                for (const fechar of botoesFechar) fechar.disabled = false;
                formulario.removeAttribute("aria-busy");
                atualizarBotoes();
            }
        });
    }

    // Recalcula os status se a aba ficar aberta durante a mudança de dia.
    function atualizarStatusDoDia() {
        if (dados && QualAba() === aba && dataExibida !== vacinacaoDados.hoje()) renderizar();
    }

    // Volta à primeira página ao aplicar o filtro da aba.
    function aplicarFiltro() {
        if (dados) mostrarAnimais(false);
    }

    // Conecta os botões e formulários ao abrir a aba pela primeira vez.
    function configurarAba() {
        elemento(aba).addEventListener("click", acionarLinha);
        elemento("editarCadastroVacinacao").addEventListener("click", () => {
            const { tipo, registro } = registroSelecionado;
            elemento("menuAcoesVacinacao").hidePopover();
            if (tipo === "vacinas") abrirCadastroVacina(registro);
            else abrirCadastroLote(registro);
        });
        elemento("verAplicacoesLote").addEventListener("click", () => {
            elemento("menuAcoesVacinacao").hidePopover();
            abrirDetalhes({ loteId: registroSelecionado.registro._id });
        });
        elemento("excluirCadastroVacinacao").addEventListener("click", () => {
            elemento("menuAcoesVacinacao").hidePopover();
            confirmarExclusaoCadastro();
        });
        elemento("abrirCadastroVacina").addEventListener("click", () => abrirCadastroVacina());
        elemento("abrirCadastroLote").addEventListener("click", () => abrirCadastroLote());
        elemento("abrirFiltroVacinacao").addEventListener("click", abrirFiltroAnimais);
        elemento("recarregarVacinacao").addEventListener("click", () => carregarAba(true));
        elemento("dosesLoteVacinacao").addEventListener("input", atualizarIntervalo);
        elemento("buscarAnimalLote").addEventListener("input", buscarAnimaisLote);
        elemento("opcoesAnimaisLote").addEventListener("change", atualizarSelecaoAnimais);
        for (const fechar of elemento(aba).querySelectorAll("[data-fechar-vacinacao]")) {
            fechar.addEventListener("click", () => fechar.closest("dialog").close());
        }

        configurarEnvio("formCadastroVacina", "Erro ao salvar a vacina", async formulario => {
            const campos = Object.fromEntries(new FormData(formulario));
            const { edicaoId, cadastroId } = formulario.dataset;
            const nome = campos.nome.trim();
            if (edicaoId) {
                await vacinacaoDados.editar("vacinas", edicaoId, { ...campos, revisao: Number(formulario.dataset.revisao) });
                return {
                    titulo: "Vacina atualizada",
                    descricao: `“${nome}” · ${campos.fabricante.trim() || "Sem fabricante"} · ${campos.doenca_alvo.trim() || "Sem doença-alvo"}.`
                };
            }
            await vacinacaoDados.cadastrar("vacinas", { ...campos, id: cadastroId });
            return {
                titulo: "Vacina cadastrada",
                descricao: `“${nome}” foi adicionada ao catálogo e já pode ser usada em um lote.`
            };
        });

        configurarEnvio("formCadastroLote", "Erro ao salvar o lote de vacinação", async formulario => {
            const { edicaoId, cadastroId } = formulario.dataset;
            const animaisIds = [...formulario.querySelectorAll("[name=animais_ids]:checked")].map(caixa => caixa.value);

            const campos = {
                nome: formulario.elements.nome.value,
                vacina_id: formulario.elements.vacina_id.value,
                animais_ids: animaisIds,
                quantidade_doses: Number(formulario.elements.quantidade_doses.value),
                intervalo_dias: formulario.elements.intervalo_dias.disabled ? 0 : Number(formulario.elements.intervalo_dias.value),
                data_primeira_dose: formulario.elements.data_primeira_dose.value
            };
            const nome = campos.nome.trim();

            const quantidade = animaisIds.length === 1 ? "1 animal" : `${animaisIds.length} animais`;
            const vacina = formulario.elements.vacina_id.selectedOptions[0].textContent;
            const doses = campos.quantidade_doses === 1 ? "1 dose" : `${campos.quantidade_doses} doses`;
            const primeira = vacinacaoDados.formatarData(campos.data_primeira_dose);
            const agendamento = `${vacina} · ${quantidade} · ${doses} por animal · primeira dose em ${primeira}.`;
            if (edicaoId) {
                await vacinacaoDados.editar("lotes", edicaoId, { ...campos, revisao: Number(formulario.dataset.revisao) });
                return {
                    titulo: "Lote de vacinação atualizado",
                    descricao: `“${nome}” · ${agendamento}`
                };
            }
            await vacinacaoDados.cadastrar("lotes", { ...campos, id: cadastroId });
            return {
                titulo: "Lote de vacinação cadastrado",
                descricao: `“${nome}” · ${agendamento}`
            };
        }, {
            buscarAnimal: campo => {
                if (!campo.form.querySelector("[name=animais_ids]:checked")) {
                    return "Selecione pelo menos um animal para o lote.";
                }
            }
        });

        configurarEnvio("formExclusaoVacinacao", "Erro ao excluir o cadastro de vacinação", async formulario => {
            const { tipo, registroId, nomeRegistro } = formulario.dataset;
            const vacina = tipo === "vacinas";
            await vacinacaoDados.excluir(tipo, registroId, Number(formulario.dataset.revisao));
            return {
                titulo: vacina ? "Vacina excluída" : "Lote excluído",
                descricao: `“${nomeRegistro}” saiu ${vacina ? "do catálogo" : "da lista de lotes"}. As aplicações continuam disponíveis no histórico.`
            };
        });

        configurarEnvio("formEditarAplicacao", "Erro ao atualizar a dose", async formulario => {
            const { aplicacaoId, campo, vacinaId, revisao, revisaoVacina, revisaoAnimal } = formulario.dataset;
            const data = formulario.elements.data.value;
            const resumo = elemento("resumoEditarAplicacao").textContent;
            await vacinacaoDados.atualizarAplicacao(aplicacaoId, campo, data, {
                vacinaId, revisao: Number(revisao), revisaoVacina: Number(revisaoVacina), revisaoAnimal: Number(revisaoAnimal)
            });
            const dataFormatada = vacinacaoDados.formatarData(data);
            if (campo === "data_aplicacao") {
                return {
                    titulo: "Aplicação registrada",
                    descricao: `${resumo}. A dose foi aplicada em ${dataFormatada}.`
                };
            }
            return {
                titulo: "Dose reagendada",
                descricao: `${resumo}. A nova data prevista é ${dataFormatada}.`
            };
        });

        document.addEventListener("visibilitychange", atualizarStatusDoDia);
        setInterval(atualizarStatusDoDia, 30000);
    }

    // Carrega a vacinação sem usar ou alterar o campo de status legado dos animais.
    function abrir() {
        if (!inicializada) {
            configurarAba();
            inicializada = true;
        }
        return carregarAba(true);
    }

    return { abrir, aplicarFiltro };
})();
