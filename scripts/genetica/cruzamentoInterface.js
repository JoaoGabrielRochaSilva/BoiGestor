/* A simulação apenas consulta. A gravação continua no formulário de matrizes. */
const cruzamentoInterface = (() => {
    const $id = id => document.getElementById(id);
    let simulacao;
    let calculo;
    let verificacao;
    let parAtual;

    function alerta(destino, dados) {
        const { situacao, relacao, comuns, geracoes } = dados;
        const bloco = document.createElement("div");
        bloco.className = "genetica-alerta";
        bloco.dataset.situacao = situacao;
        const nomes = comuns.map(item => [item.nome, item.ID && "#" + item.ID]
            .filter(Boolean).join(" · ")).filter(Boolean);
        if (situacao === "parentes") {
            const titulo = document.createElement("strong");
            titulo.textContent = "Alerta de consanguinidade";
            bloco.append(titulo, document.createElement("br"), relacao + ".");
            if (nomes.length) bloco.append(" Vínculos na árvore — " + nomes.join(", ") + ".");
        } else if (situacao === "incompleto") {
            bloco.textContent = "Dados insuficientes. Há lacunas nas primeiras " + geracoes +
                " gerações. O parentesco não pode ser descartado.";
        } else {
            bloco.textContent = "Nenhum parentesco encontrado nos registros disponíveis. As primeiras " +
                geracoes + " gerações estão completas.";
        }
        destino.replaceChildren(bloco);
        composicaoInterface.mostrarCoeficiente(destino, dados, "Consanguinidade esperada da cria (F)");
    }

    function limparAlerta() {
        verificacao?.abort();
        verificacao = null;
        parAtual = null;
        $id("alertaCruzamento").hidden = true;
        const campo = $id("formEventoMatrizes").elements.confirmarParentesco;
        campo.checked = campo.required = false;
        campo.disabled = campo.parentElement.hidden = true;
    }

    async function conferirCobertura(form) {
        const { matriz, reprodutor, confirmarParentesco } = form.elements;
        const destino = $id("alertaCruzamento");
        if (reprodutor.disabled || !matriz.value || !reprodutor.value || reprodutor.value === "novo") {
            limparAlerta();
            if (!reprodutor.disabled && matriz.value) {
                destino.hidden = false;
                destino.textContent = reprodutor.value === "novo" ? "Doador novo sem genealogia para verificar o parentesco." :
                    "Selecione um reprodutor ou doador para verificar o parentesco.";
            }
            return;
        }
        const chave = matriz.value + "/" + reprodutor.value;
        if (parAtual === chave) return;
        limparAlerta();
        parAtual = chave;
        const controle = new AbortController();
        verificacao = controle;
        const restaurar = iniciarAcaoBotao(form.querySelector("[type=submit]"), "Verificando…", controle.signal);
        destino.hidden = false;
        destino.textContent = "Verificando parentesco…";
        try {
            const dados = await geneticaDados.simular(reprodutor.value, matriz.value, controle.signal);
            if (controle.signal.aborted) return;
            alerta(destino, dados.parentesco);
            if (dados.parentesco.situacao === "parentes") {
                confirmarParentesco.disabled = confirmarParentesco.parentElement.hidden = false;
                confirmarParentesco.required = true;
            }
        } catch (erro) {
            if (controle.signal.aborted) return;
            parAtual = null;
            destino.textContent = "Parentesco não verificado. " + erro.message;
        } finally {
            restaurar();
            if (verificacao === controle) verificacao = null;
        }
    }

    function podeSalvar(form) {
        if (!verificacao) return true;
        notificarTexto("Verificando parentesco", "Aguarde a consulta antes de salvar.", "aviso", form.closest("dialog"));
        return false;
    }

    function invalidarSimulacao() {
        simulacao?.abort();
        $id("resultadoSimulador").replaceChildren();
        $id("registrarCobertura").hidden = true;
        $id("formSimulador").querySelector("button").disabled = false;
    }

    function limpar() {
        invalidarSimulacao();
        const form = $id("formSimulador");
        form.elements.paiId.disabled = form.elements.maeId.disabled = true;
        form.querySelector("button").disabled = true;
        $id("orientacaoSimulador").textContent = "Aguardando a lista de animais.";
    }

    function carregar(animais, opcoes) {
        const { paiId, maeId } = $id("formSimulador").elements;
        const ativos = animais.filter(item => item.origem !== "arquivado");
        const machos = ativos.filter(item => item.sexo === "Macho" || item.tipo === "Reprodutor");
        const femeas = ativos.filter(item => item.sexo === "Fêmea" || ["Matriz", "Leiteira"].includes(item.tipo));
        opcoes(paiId, machos, paiId.value, "Selecione o macho");
        opcoes(maeId, femeas, maeId.value, "Selecione a fêmea");
        paiId.disabled = !machos.length;
        maeId.disabled = !femeas.length;
        const falta = paiId.disabled || maeId.disabled;
        $id("formSimulador").querySelector("button").disabled = falta;
        $id("orientacaoSimulador").textContent = falta
            ? "Cadastre um macho e uma fêmea ou complete o sexo nas fichas existentes."
            : "Para incluir animais sem finalidade reprodutiva, informe o sexo na ficha.";
    }

    async function simular(evento) {
        evento.preventDefault();
        const form = evento.currentTarget;
        if (!validarFormulario(form)) return;
        invalidarSimulacao();
        const controle = new AbortController();
        simulacao = controle;
        const paiId = form.elements.paiId.value;
        const maeId = form.elements.maeId.value;
        const destino = $id("resultadoSimulador");
        const registrar = $id("registrarCobertura");
        const botao = form.querySelector("button");
        const restaurar = iniciarAcaoBotao(botao, "Simulando…", controle.signal);
        destino.textContent = "Analisando cruzamento…";
        try {
            const dados = await geneticaDados.simular(paiId, maeId, controle.signal);
            if (controle.signal.aborted) return;
            alerta(destino, dados.parentesco);
            composicaoInterface.mostrar(destino, dados.composicao);
            registrar.hidden = !dados.permiteCobertura && !dados.permiteInseminacao;
            registrar.textContent = dados.permiteInseminacao ? "Registrar inseminação" : "Registrar cobertura";
            registrar.onclick = () => clicou("Relatório", { paiId, maeId });
            if (registrar.hidden) {
                const nota = document.createElement("p");
                nota.textContent = "A cobertura exige um reprodutor do rebanho e uma matriz com acompanhamento reprodutivo.";
                destino.append(nota);
            }
        } catch (erro) {
            if (controle.signal.aborted) return;
            destino.replaceChildren();
            notificarErroFormulario(form, "Erro ao simular cruzamento", erro);
        } finally {
            restaurar();
        }
    }

    async function calcular(evento) {
        evento.preventDefault();
        const form = evento.currentTarget;
        if (!validarFormulario(form)) return;
        calculo?.abort();
        const controle = new AbortController();
        calculo = controle;
        const restaurar = iniciarAcaoBotao(form.querySelector('[type="submit"]'), "Calculando…", controle.signal);
        const destino = $id("resultadoCalculadora");
        destino.textContent = "Calculando…";
        try {
            const pai = composicaoInterface.ler(form, "pai");
            const mae = composicaoInterface.ler(form, "mae");
            const dados = await geneticaDados.calcular(pai, mae, controle.signal);
            if (controle.signal.aborted) return;
            destino.replaceChildren();
            composicaoInterface.mostrar(destino, dados);
        } catch (erro) {
            if (controle.signal.aborted) return;
            destino.replaceChildren();
            notificarErroFormulario(form, "Confira os percentuais", erro);
        } finally {
            restaurar();
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        const simulador = $id("formSimulador");
        simulador.onchange = invalidarSimulacao;
        simulador.onsubmit = simular;
        const form = $id("formCalculadora");
        form.querySelector(".campos-genetica").append(
            composicaoInterface.criar("pai", "Pai"), composicaoInterface.criar("mae", "Mãe"));
        form.onsubmit = calcular;
        form.oninput = () => {
            calculo?.abort();
            $id("resultadoCalculadora").replaceChildren();
        };
    });

    return { carregar, limpar, limparAlerta, conferirCobertura, podeSalvar };
})();
