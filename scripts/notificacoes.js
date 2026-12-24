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
    mensagem.setAttribute("role", tipo === 2 ? "alert" : "status");
    mensagem.showPopover();
    temporizadorMensagem = setTimeout(() => {
        mensagem.classList.replace("mensagemAtiva", "mensagemDesativa");
        temporizadorMensagem = setTimeout(() => {
            mensagem.classList.remove("mensagemDesativa");
            if (mensagem.matches(":popover-open")) mensagem.hidePopover();
        }, 400);
    }, 5000);
}

function notificarErroFormulario(form, titulo, erro, nomesCampos = {}) {
    const nome = Object.hasOwn(nomesCampos, erro.campo) ? nomesCampos[erro.campo] : erro.campo;
    const campo = nome && form.elements.namedItem(nome);
    notificarTexto(titulo, erro.message, 2, form.closest("dialog"));
    if (campo?.willValidate && campo.getClientRects().length) campo.focus();
}

// Usa a ordem dos campos no formulário também para as regras de negócio.
function validarFormulario(form, regras = {}) {
    for (const campo of form.elements) {
        if (!campo.willValidate || !campo.getClientRects().length) continue;
        const regra = Object.hasOwn(regras, campo.name) ? regras[campo.name] : undefined;
        const mensagem = campo.validationMessage ||
            (campo.required && !campo.value.trim() ? "Preencha este campo." : regra?.(campo));
        if (!mensagem) continue;
        notificarErroFormulario(form, "Confira os dados", { message: mensagem, campo: campo.name });
        return false;
    }
    return true;
}

function mostrarErroAutenticacao(texto) {
    const mensagem = document.getElementById("mensagem");
    mensagem.textContent = texto;
    $(mensagem).stop(true, true).hide().fadeIn(250);
}
