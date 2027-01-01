// Guarde a seleção da prévia mesmo se outra aba atualizar a tabela durante a confirmação.
const restauracaoInterface = (() => {
    const elemento = id => document.getElementById(id);
    const dialogo = elemento("restaurarArquivados");
    const form = elemento("formRestauracao");
    const confirmar = form.querySelector('[type="submit"]');
    const cancelar = elemento("cancelarRestauracao");
    const resumo = elemento("resumoRestauracao");
    const lista = elemento("itensRestauracao");
    const erro = elemento("erroRestauracao");
    const novoID = form.elements.novoID;
    const aceite = form.elements.confirmarAvisos;
    let consulta;
    let selecionados = [];
    let lote;
    let enviando = false;

    function linha(animal, mensagem) {
        const item = document.createElement("li");
        const nome = document.createElement("strong");
        nome.textContent = [animal.nome, animal.ID != null ? "#" + animal.ID : ""].filter(Boolean).join(" · ");
        item.append(nome, " — " + mensagem);
        lista.append(item);
    }

    function solicitarID(mostrar) {
        elemento("campoNovoID").hidden = !mostrar;
        novoID.required = mostrar;
    }

    function exibirPrevia(itens) {
        selecionados = itens.filter(item => !item.impedimentos.length);
        const total = selecionados.length;
        resumo.textContent = lote
            ? `${total} de ${itens.length} disponíveis para restauração. Confira a seleção de todas as páginas.`
            : "Este animal voltará ao rebanho ativo.";
        for (const item of itens) {
            if (item.impedimentos.length) {
                linha(item.animal, "Permanecerá arquivado. " + item.impedimentos.join(" "));
            } else {
                const avisos = [...item.avisos];
                if (item.conflitoID) avisos.push("O ID está ausente ou em uso. Informe um novo ID.");
                linha(item.animal, avisos.join(" ") || "Disponível para restauração");
            }
        }
        if (!lote && total) {
            solicitarID(itens[0].conflitoID);
            aceite.required = itens[0].avisos.length > 0;
            elemento("revisaoRestauracao").hidden = !aceite.required;
        }
        if (!total) {
            resumo.textContent = "Nenhum animal disponível para restauração.";
            cancelar.textContent = "Fechar";
        }
        confirmar.textContent = lote ? "Restaurar (" + total + ")" : "Restaurar animal";
        confirmar.disabled = !total;
    }

    async function abrir(animais, emLote) {
        if (dialogo.open || !animais.length) return;
        lote = emLote;
        selecionados = [];
        form.reset();
        solicitarID(false);
        aceite.required = false;
        elemento("revisaoRestauracao").hidden = true;
        elemento("notaRestauracao").hidden = false;
        elemento("tituloRestauracao").textContent = lote ? "Restaurar animais" : "Restaurar animal";
        lista.replaceChildren();
        erro.textContent = "";
        resumo.textContent = "Conferindo os dados e vínculos…";
        cancelar.textContent = "Cancelar";
        confirmar.disabled = true;
        confirmar.hidden = false;
        confirmar.textContent = "Restaurar";
        dialogo.showModal();
        const controle = new AbortController();
        consulta = controle;
        try {
            const itens = await arquivadosDados.analisar(animais, lote, controle.signal);
            if (!controle.signal.aborted && sessaoDaPaginaAtiva()) exibirPrevia(itens);
        } catch (falha) {
            if (!controle.signal.aborted && sessaoDaPaginaAtiva()) resumo.textContent = falha.message;
        }
    }

    async function enviar(evento) {
        evento.preventDefault();
        if (enviando || confirmar.disabled || !selecionados.length) return;
        const restaurarBotao = iniciarAcaoBotao(confirmar, "Restaurando…");
        enviando = true;
        cancelar.disabled = true;
        erro.textContent = "";
        let concluido = false;
        try {
            if (lote) {
                const animais = selecionados.map(item => item.animal);
                const resultados = await arquivadosDados.restaurarLote(animais, quantidade => {
                    resumo.textContent = `Processados ${quantidade} de ${animais.length}.`;
                });
                const total = resultados.filter(item => item.success).length;
                lista.replaceChildren();
                resultados.forEach((item, i) => linha(animais[i], item.success ? "Restaurado" : item.erro));
                resumo.textContent = `Restaurados ${total} de ${animais.length} confirmados.`;
                elemento("tituloRestauracao").textContent = "Resultado da restauração";
                cancelar.textContent = "Fechar";
                confirmar.hidden = true;
            } else {
                await arquivadosDados.restaurar(selecionados[0], novoID.required ? novoID.value.trim() : undefined);
                dialogo.close();
                notificarTexto("Animal restaurado", "O animal voltou ao rebanho ativo. Revise a agenda de vacinação.", "sucesso");
            }
            concluido = true;
        } catch (falha) {
            erro.textContent = falha.message;
            if (!lote && falha.campo === "novoID") {
                solicitarID(true);
                novoID.focus();
            } else {
                confirmar.hidden = true;
                cancelar.textContent = "Fechar";
                resumo.textContent = "Confira a lista atualizada antes de tentar novamente.";
            }
        } finally {
            enviando = false;
            cancelar.disabled = false;
            restaurarBotao();
            confirmar.disabled = confirmar.hidden;
            if (dialogo.open && confirmar.hidden) cancelar.focus();
        }
        if (concluido || confirmar.hidden) await atualizarTabela();
    }

    function iniciar() {
        cancelar.addEventListener("click", () => dialogo.close());
        dialogo.addEventListener("cancel", evento => {
            if (enviando) evento.preventDefault();
        });
        dialogo.addEventListener("close", () => consulta?.abort());
        form.addEventListener("submit", enviar);
    }

    return { iniciar, abrir };
})();
