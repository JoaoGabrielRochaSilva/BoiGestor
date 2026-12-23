/*
    Apresentação das mensagens do sistema e dos formulários de autenticação.
*/
let temporizadorMensagem;

function notificarTexto(titulo, texto, tipo, dialog) {
    const mensagem = document.querySelector(".mensagem");
    if (!mensagem) return;

    const cabecalho = document.createElement("h1");
    cabecalho.textContent = titulo;
    mensagem.replaceChildren(cabecalho);

    if (texto) {
        const descricao = document.createElement("p");
        descricao.textContent = texto;
        mensagem.append(descricao);
    }

    // Mantém a mensagem na camada do diálogo ativo e renderiza os dados como texto.
    clearTimeout(temporizadorMensagem);
    if (mensagem.matches(":popover-open")) mensagem.hidePopover();
    const destino = dialog?.open ? dialog : document.querySelector("main");
    if (mensagem.parentElement !== destino) destino.append(mensagem);

    mensagem.classList.remove("mensagem-branca", "mensagem-vermelha", "mensagemAtiva", "mensagemDesativa");
    mensagem.classList.add(tipo === 2 ? "mensagem-vermelha" : "mensagem-branca", "mensagemAtiva");
    mensagem.showPopover();
    temporizadorMensagem = setTimeout(() => {
        mensagem.classList.replace("mensagemAtiva", "mensagemDesativa");
        temporizadorMensagem = setTimeout(() => {
            mensagem.classList.remove("mensagemDesativa");
            if (mensagem.matches(":popover-open")) mensagem.hidePopover();
        }, 400);
    }, 5000);
}

function mostrarErroAutenticacao(texto) {
    const mensagem = document.getElementById("mensagem");
    mensagem.textContent = texto;
    $(mensagem).stop(true, true).hide().fadeIn(250);
}
