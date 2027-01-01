const exclusaoArquivadoInterface = (() => {
    const dialogo = document.getElementById("excluirArquivado");
    const fechar = dialogo.querySelector("[command=close]");
    const titulo = document.getElementById("tituloExclusaoArquivo");
    const alvo = document.getElementById("alvoExclusaoArquivo");
    const estado = document.getElementById("estadoExclusaoArquivo");
    const lista = document.getElementById("impactoExclusaoArquivo");
    const form = document.getElementById("formExclusaoArquivo");
    const cancelar = document.getElementById("cancelarExclusaoArquivo");
    const confirmar = form.querySelector("[type=submit]");
    const aceite = form.elements.aceite;
    let consulta;
    let previa;
    let enviando = false;

    function limpar() {
        previa = null;
        lista.replaceChildren();
        aceite.checked = false;
        aceite.disabled = true;
        aceite.closest("label").hidden = true;
        confirmar.disabled = true;
        confirmar.hidden = true;
    }

    function detalhar(texto) {
        const item = document.createElement("li");
        item.textContent = texto;
        lista.append(item);
    }

    function impedir(mensagem) {
        limpar();
        titulo.textContent = "Exclusão indisponível";
        estado.textContent = mensagem;
        cancelar.querySelector("span").textContent = "Fechar";
    }

    async function abrir(animal, identificacao) {
        if (dialogo.open || enviando) return;
        limpar();
        titulo.textContent = "Exclusão permanente";
        alvo.textContent = identificacao;
        estado.textContent = "Conferindo histórico e vínculos…";
        cancelar.querySelector("span").textContent = "Cancelar";
        const controle = new AbortController();
        consulta = controle;
        dialogo.showModal();
        try {
            const resultado = await arquivadosDados.impactoExclusao(animal, controle.signal);
            if (controle.signal.aborted || !sessaoDaPaginaAtiva() || !dialogo.open) return;
            if (resultado.bloqueios.length) {
                impedir("O animal permanecerá arquivado pelos seguintes motivos.");
                resultado.bloqueios.forEach(detalhar);
                return;
            }
            const { historico, pesagens, canceladas, lotes } = resultado.quantidades;
            estado.textContent = "Além da ficha arquivada, serão apagados os registros abaixo.";
            detalhar(`Pesagens: ${pesagens}`);
            detalhar(`Outros registros da linha do tempo: ${historico - pesagens}`);
            detalhar(`Doses canceladas: ${canceladas}`);
            if (lotes) detalhar(`Vínculos com lotes de vacinação: ${lotes}. Os lotes serão mantidos.`);
            previa = resultado;
            aceite.disabled = false;
            aceite.closest("label").hidden = false;
            confirmar.hidden = false;
        } catch (erro) {
            if (!controle.signal.aborted && sessaoDaPaginaAtiva()) impedir(erro.message);
        }
    }

    async function enviar(evento) {
        evento.preventDefault();
        if (!previa || !aceite.checked || enviando || confirmar.disabled) return;
        enviando = true;
        fechar.disabled = cancelar.disabled = true;
        aceite.disabled = true;
        const restaurar = iniciarAcaoBotao(confirmar, "Excluindo…");
        const nome = alvo.textContent;
        let falha;
        try {
            await arquivadosDados.excluirPermanentemente(previa);
        } catch (erro) {
            falha = erro;
        } finally {
            restaurar();
            enviando = false;
            fechar.disabled = cancelar.disabled = false;
        }
        if (!sessaoDaPaginaAtiva()) return;
        if (falha) {
            impedir(falha.message);
            cancelar.focus();
        } else {
            dialogo.close();
            notificarTexto("Animal excluído permanentemente", nome, "sucesso");
        }
        // Uma falha de rede também pode ocorrer depois de o servidor confirmar a transação.
        await atualizarTabela();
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
        aceite.addEventListener("change", () => {
            confirmar.disabled = !aceite.checked || !previa || enviando;
        });
        form.addEventListener("submit", enviar);
    }

    return { iniciar, abrir };
})();
