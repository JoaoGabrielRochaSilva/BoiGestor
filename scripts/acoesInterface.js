// Ações comuns às linhas do tempo e à árvore genealógica.
function botaoHistorico(texto, icone, acao, perigo = false) {
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "acao-historico" + (perigo ? " perigo" : "");
    const simbolo = document.createElement("i");
    simbolo.className = "fa-solid fa-" + icone;
    simbolo.setAttribute("aria-hidden", "true");
    botao.append(simbolo, " " + texto);
    if (acao) botao.addEventListener("click", acao);
    return botao;
}

function confirmarRemocao({ titulo, descricao, executar, atualizar, desvincular = false }) {
    const dialog = document.getElementById("confirmarRemocao");
    if (dialog.open) return;
    const form = dialog.querySelector("form");
    const botao = form.querySelector("[type=submit]");
    const cancelar = dialog.querySelectorAll("[data-cancelar]");
    document.getElementById("tituloRemocao").textContent = titulo;
    document.getElementById("descricaoRemocao").textContent = descricao;
    dialog.querySelector("h2 i").className = desvincular ? "fa-solid fa-link-slash" : "fa-regular fa-trash-can";
    botao.textContent = desvincular ? "Desvincular" : "Confirmar exclusão";
    for (const item of cancelar) item.onclick = () => dialog.close();
    dialog.oncancel = evento => {
        if (botao.disabled) evento.preventDefault();
    };
    form.onsubmit = async evento => {
        evento.preventDefault();
        if (botao.disabled) return;
        const restaurar = iniciarAcaoBotao(botao, desvincular ? "Desvinculando…" : "Excluindo…");
        for (const item of cancelar) item.disabled = true;
        let resultado;
        try {
            resultado = await executar();
        } catch (erro) {
            notificarTexto("Não foi possível concluir", erro.message, "erro", dialog);
            return;
        } finally {
            restaurar();
            for (const item of cancelar) item.disabled = false;
        }
        dialog.close();
        await atualizar(resultado);
    };
    dialog.showModal();
}
