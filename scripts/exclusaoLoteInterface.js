const exclusaoLoteInterface = (() => {
    const dialogo = document.getElementById("excluirArquivadosLote");
    const fechar = dialogo.querySelector("[command=close]");
    const titulo = document.getElementById("tituloExclusaoLote");
    const escopo = document.getElementById("escopoExclusaoLote");
    const estado = document.getElementById("estadoExclusaoLote");
    const detalhes = document.getElementById("detalhesExclusaoLote");
    const form = document.getElementById("formExclusaoLote");
    const cancelar = document.getElementById("cancelarExclusaoLote");
    const avancar = document.getElementById("avancarExclusaoLote");
    const confirmar = form.querySelector("[type=submit]");
    const campo = form.elements.confirmacao;
    const frase = document.getElementById("fraseExclusaoLote");
    let consulta;
    let previa;
    let enviando = false;

    function limpar() {
        previa = null;
        detalhes.replaceChildren();
        avancar.hidden = true;
        campo.value = "";
        campo.disabled = true;
        campo.closest("label").hidden = true;
        confirmar.disabled = true;
        confirmar.hidden = true;
    }

    function listar(rotulo, itens) {
        if (!itens.length) return;
        const grupo = document.createElement("details");
        const resumo = document.createElement("summary");
        resumo.textContent = rotulo + " (" + itens.length + ")";
        const lista = document.createElement("ul");
        for (const { animal, motivo } of itens) {
            const linha = document.createElement("li");
            linha.textContent = [animal.nome, "#" + animal.ID, motivo].filter(Boolean).join(" · ");
            lista.append(linha);
        }
        grupo.append(resumo, lista);
        detalhes.append(grupo);
    }

    async function abrir(animais, filtrados) {
        if (dialogo.open || enviando || !animais.length) return;
        limpar();
        titulo.textContent = "Revisar exclusão em lote";
        escopo.textContent = (filtrados ? "Arquivados nos filtros atuais" : "Todos os arquivados") +
            " · Todas as páginas (" + animais.length + ")";
        estado.textContent = "Conferindo histórico e vínculos…";
        cancelar.querySelector("span").textContent = "Cancelar";
        const controle = new AbortController();
        consulta = controle;
        dialogo.showModal();
        try {
            const resultado = await arquivadosDados.analisarExclusaoLote(animais, controle.signal, n => {
                if (!controle.signal.aborted) estado.textContent = `Verificando fichas… ${n} de ${animais.length}`;
            });
            if (controle.signal.aborted || !sessaoDaPaginaAtiva() || !dialogo.open) return;
            const { elegiveis, bloqueados, totais } = resultado;
            const n = elegiveis.length;
            listar("Preservados por bloqueio", bloqueados);
            if (!n) {
                estado.textContent = "Nenhuma ficha pode ser excluída.";
                cancelar.querySelector("span").textContent = "Fechar";
                return;
            }
            listar("Para excluir permanentemente", elegiveis.map(animal => ({ animal })));
            const { historico, pesagens, canceladas, lotes } = totais;
            estado.textContent = `Fichas a excluir: ${n}. Também serão apagados os registros individuais. ` +
                `Pesagens: ${pesagens} · Outros registros: ${historico - pesagens} · Doses canceladas: ${canceladas}.` +
                (lotes ? ` Vínculos removidos: ${lotes}. Os lotes de vacinação serão mantidos.` : "");
            frase.textContent = `EXCLUIR ${n} ${n === 1 ? "ANIMAL" : "ANIMAIS"}`;
            previa = resultado;
            avancar.hidden = false;
        } catch (erro) {
            if (controle.signal.aborted || !sessaoDaPaginaAtiva()) return;
            estado.textContent = erro.message;
            cancelar.querySelector("span").textContent = "Fechar";
        }
    }

    function concluir({ resultados, interrupcao, pendentes = 0 }) {
        const { elegiveis, bloqueados } = previa;
        const excluidos = [];
        const falhas = [];
        resultados.forEach((item, i) => {
            const animal = elegiveis[i];
            if (item.success) excluidos.push({ animal });
            else falhas.push({ animal, motivo: item.erro });
        });
        limpar();
        titulo.textContent = interrupcao ? "Exclusão interrompida" : "Resultado da exclusão";
        estado.textContent = `Exclusões confirmadas: ${excluidos.length}. Preservados: ${bloqueados.length + falhas.length}.`;
        listar("Preservados por bloqueio", bloqueados);
        listar("Não excluídos após revalidação", falhas);
        if (interrupcao) {
            estado.textContent += " " + interrupcao + " Confira a lista antes de tentar novamente.";
            const restantes = elegiveis.slice(resultados.length).map(animal => ({ animal }));
            listar("Sem confirmação", restantes.slice(0, pendentes));
            listar("Não enviados", restantes.slice(pendentes));
        }
        listar("Excluídos", excluidos);
        cancelar.querySelector("span").textContent = "Fechar";
    }

    async function enviar(evento) {
        evento.preventDefault();
        if (!previa || enviando || campo.disabled || campo.value !== frase.textContent) return;
        enviando = true;
        fechar.disabled = cancelar.disabled = campo.disabled = true;
        const restaurar = iniciarAcaoBotao(confirmar, "Excluindo…");
        const total = previa.elegiveis.length;
        const progresso = n => { estado.textContent = `Processando fichas… ${n} de ${total}`; };
        progresso(0);
        try {
            const resultado = await arquivadosDados.excluirLote(previa, campo.value, progresso);
            if (sessaoDaPaginaAtiva()) concluir(resultado);
        } finally {
            restaurar();
            confirmar.disabled = true;
            enviando = false;
            fechar.disabled = cancelar.disabled = false;
            cancelar.focus();
        }
        if (sessaoDaPaginaAtiva()) await atualizarTabela();
    }

    function iniciar() {
        cancelar.addEventListener("click", () => dialogo.close());
        dialogo.addEventListener("cancel", evento => {
            if (enviando) evento.preventDefault();
        });
        dialogo.addEventListener("close", () => {
            if (dialogo.open) return;
            consulta?.abort();
            limpar();
        });
        avancar.addEventListener("click", () => {
            titulo.textContent = "Confirmar exclusão permanente";
            avancar.hidden = true;
            campo.closest("label").hidden = campo.disabled = confirmar.hidden = false;
            campo.focus();
        });
        campo.addEventListener("input", () => {
            confirmar.disabled = enviando || campo.value !== frase.textContent;
        });
        form.addEventListener("submit", enviar);
    }

    return { iniciar, abrir };
})();
