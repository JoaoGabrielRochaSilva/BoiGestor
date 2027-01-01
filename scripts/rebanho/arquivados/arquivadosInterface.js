const arquivadosInterface = (() => {
    const elemento = id => document.getElementById(id);
    const data = dia => dia ? vacinacaoDados.formatarData(dia) : "Não registrada";
    const motivo = animal => arquivadosDados.motivos[animal.motivoSaida] || "Não informado";
    let animais = null;
    let exibidos = [];
    let filtrados = false;
    let leitura;
    let consultaFicha;
    let erro = "";

    function texto(tag, valor) {
        const item = document.createElement(tag);
        item.textContent = valor ?? "—";
        return item;
    }

    function alternar(arquivados) {
        elemento("verAtivos").setAttribute("aria-pressed", String(!arquivados));
        elemento("verArquivados").setAttribute("aria-pressed", String(arquivados));
        elemento("novoAnimal").hidden = arquivados;
        elemento("restaurarTodos").hidden = !arquivados;
        elemento("excluirTodos").hidden = !arquivados;
        elemento("listaArquivados").hidden = !arquivados;
        if (arquivados) renderizar();
    }

    function preencher(tabela, resultado) {
        const corpo = tabela.tBodies[0];
        corpo.replaceChildren();
        for (const animal of resultado) {
            const linha = corpo.insertRow();
            linha.dataset.arquivo = animal.id;
            linha.insertCell().textContent = "#" + animal.ID;
            const botao = texto("button", animal.nome || "Consultar ficha");
            botao.type = "button";
            botao.className = "link-vacinacao";
            botao.setAttribute("aria-haspopup", "dialog");
            linha.insertCell().append(botao);
            linha.insertCell().textContent = animal.raca || "—";
            linha.insertCell().textContent = animal.tipo || "—";
            const saida = linha.insertCell();
            saida.textContent = data(animal.diaSaida);
            saida.dataset.order = animal.arquivadoEm || "";
            const etiqueta = texto("span", motivo(animal));
            etiqueta.className = "span-cinza";
            linha.insertCell().append(etiqueta);
            const restaurar = texto("button", "Restaurar");
            restaurar.type = "button";
            restaurar.className = "botao-restaurar";
            restaurar.setAttribute("aria-haspopup", "dialog");
            restaurar.setAttribute("aria-label", "Restaurar " + identificacao(animal));
            const excluir = botaoHistorico("Excluir", "trash-can", null, true);
            excluir.setAttribute("aria-label", "Excluir permanentemente " + identificacao(animal));
            excluir.setAttribute("aria-haspopup", "dialog");
            excluir.classList.add("excluir-arquivado");
            const acoes = document.createElement("div");
            acoes.className = "acoes-arquivado";
            acoes.append(restaurar, excluir);
            linha.insertCell().append(acoes);
        }
        return resultado.length > 0;
    }

    function renderizar(manterPagina = false) {
        if (elemento("listaArquivados").hidden) return;
        const filtros = Object.fromEntries(new FormData(elemento("filtrosArquivados")));
        const periodoInvalido = filtros.inicio && filtros.fim && filtros.inicio > filtros.fim;
        const resultado = animais && !periodoInvalido ? arquivadosDados.filtrar(animais, filtros) : [];
        exibidos = resultado;
        filtrados = Object.values(filtros).some(Boolean);
        const escopo = filtrados ? "filtrados" : "todos";
        const quantidade = resultado.length ? ` (${resultado.length})` : "";
        for (const [id, acao] of [["restaurarTodos", "Restaurar"], ["excluirTodos", "Excluir"]]) {
            const botao = elemento(id);
            botao.disabled = !resultado.length;
            botao.textContent = acao + " " + escopo + quantidade;
        }
        let aviso = erro || "Carregando animais arquivados…";
        if (animais) {
            aviso = `Exibindo ${resultado.length} de ${animais.length}`;
            if (!resultado.length) aviso = animais.length ? "Nenhum animal corresponde aos filtros." : "Nenhum animal arquivado.";
            if (periodoInvalido) aviso = "A data inicial deve ser anterior ou igual à final.";
        }
        elemento("estadoArquivados").textContent = aviso;
        elemento("relerArquivados").hidden = !erro;
        elemento("conteudoArquivados").hidden = !resultado.length;
        // Durante a releitura, a tabela fica oculta sem perder a página selecionada.
        if (animais) atualizarTabelaPaginada("tabelaArquivados", tabela => preencher(tabela, resultado), { manterPagina });
    }

    async function atualizar() {
        leitura?.abort();
        const controle = new AbortController();
        leitura = controle;
        // Não combine a contagem nova de ativos com uma seleção anterior de arquivos.
        animais = null;
        exibidos = [];
        erro = "";
        elemento("totalAtivos").textContent = bois.length;
        elemento("totalArquivados").textContent = "…";
        elemento("verArquivados").setAttribute("aria-busy", "true");
        renderizar();
        try {
            const lista = await arquivadosDados.listar(controle.signal);
            if (controle.signal.aborted || !sessaoDaPaginaAtiva()) return;
            animais = lista;
        } catch (falha) {
            if (controle.signal.aborted || !sessaoDaPaginaAtiva()) return;
            animais = null;
            erro = falha.message;
        }
        elemento("verArquivados").removeAttribute("aria-busy");
        elemento("totalArquivados").textContent = animais?.length ?? "—";
        renderizar(true);
    }

    function identificacao(animal) {
        return animal && [animal.nome, animal.ID != null && "#" + animal.ID].filter(Boolean).join(" · ");
    }

    function historico(titulo, linhas) {
        const grupo = document.createElement("details");
        grupo.append(texto("summary", `${titulo} (${linhas.length})`));
        const lista = document.createElement("ul");
        for (const linha of linhas) lista.append(texto("li", linha));
        grupo.append(linhas.length ? lista : texto("p", "Nenhum registro."));
        return grupo;
    }

    function mostrarFicha(animal) {
        const campos = document.createElement("dl");
        const valores = {
            "Data de saída": data(arquivadosDados.diaSaida(animal.arquivadoEm)),
            Motivo: motivo(animal), Tipo: animal.tipo, Raça: animal.raca, Sexo: animal.sexo,
            Nascimento: data(animal.nascimento), "Peso na saída": relatorioDados.medida(animal.peso, "kg"),
            Pai: identificacao(animal.pai), Mãe: identificacao(animal.mae)
        };
        for (const [campo, valor] of Object.entries(valores)) {
            const par = document.createElement("div");
            par.append(texto("dt", campo), texto("dd", valor || "—"));
            campos.append(par);
        }
        const pesagens = animal.pesagens.map(item => data(item.data) + " · " + relatorioDados.medida(item.peso, "kg"));
        const vacinas = animal.vacinacoes.map(item => {
            const situacao = item.data_aplicacao ? "Aplicada em " + data(item.data_aplicacao)
                : item.cancelada_em ? "Cancelada" : "Sem aplicação registrada";
            return `${item.nome || "Vacina não identificada"} · Dose ${item.numero_dose ?? "—"} · ${situacao}`;
        });
        elemento("tituloFichaArquivado").textContent = identificacao(animal);
        const painel = elemento("dadosArquivado");
        painel.replaceChildren(campos);
        if (!animal.versaoArquivo) painel.append(texto("p", "Arquivo antigo. Algumas informações podem estar incompletas."));
        painel.append(historico("Pesagens", pesagens), historico("Vacinações", vacinas));
    }

    async function abrirFicha(id) {
        const dialogo = elemento("fichaArquivado");
        const painel = elemento("dadosArquivado");
        const controle = new AbortController();
        consultaFicha?.abort();
        consultaFicha = controle;
        elemento("tituloFichaArquivado").textContent = "Animal arquivado";
        painel.textContent = "Carregando ficha…";
        dialogo.showModal();
        try {
            const animal = await arquivadosDados.consultar(id, controle.signal);
            if (!controle.signal.aborted && sessaoDaPaginaAtiva()) mostrarFicha(animal);
        } catch (falha) {
            if (!controle.signal.aborted && sessaoDaPaginaAtiva()) painel.textContent = falha.message;
        }
    }

    function iniciar() {
        restauracaoInterface.iniciar();
        exclusaoArquivadoInterface.iniciar();
        exclusaoLoteInterface.iniciar();
        elemento("excluirTodos").addEventListener("click", () => {
            exclusaoLoteInterface.abrir(exibidos, filtrados);
        });
        elemento("restaurarTodos").addEventListener("click", () => {
            restauracaoInterface.abrir(exibidos, true);
        });
        elemento("verAtivos").addEventListener("click", () => alternar(false));
        elemento("verArquivados").addEventListener("click", () => alternar(true));
        elemento("relerArquivados").addEventListener("click", atualizar);
        const form = elemento("filtrosArquivados");
        form.addEventListener("input", () => renderizar());
        form.addEventListener("reset", () => setTimeout(() => renderizar(), 0));
        form.addEventListener("submit", evento => evento.preventDefault());
        elemento("conteudoArquivados").addEventListener("click", evento => {
            const linha = evento.target.closest("tr[data-arquivo]");
            if (!linha) return;
            const animal = exibidos.find(item => item.id === linha.dataset.arquivo);
            if (!animal) return;
            if (evento.target.closest(".excluir-arquivado")) {
                exclusaoArquivadoInterface.abrir(animal, identificacao(animal));
            } else if (evento.target.closest(".botao-restaurar")) {
                restauracaoInterface.abrir([animal], false);
            } else if (!evento.target.closest(".acoes-arquivado")) abrirFicha(animal.id);
        });
        elemento("fichaArquivado").addEventListener("close", () => consultaFicha?.abort());
    }

    return { iniciar, atualizar };
})();
