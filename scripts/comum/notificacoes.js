/*
    Apresentação das mensagens do sistema e dos formulários de autenticação.
*/
const iconesNotificacao = {
    sucesso: "fa-circle-check",
    erro: "fa-circle-exclamation",
    aviso: "fa-triangle-exclamation"
};
let temporizadorMensagem;
let formularioComAviso;

function fecharAvisoFormulario(form) {
    if (formularioComAviso === form) fecharNotificacao(document.querySelector("div.mensagem"));
}

function fecharNotificacao(mensagem) {
    formularioComAviso = null;
    clearTimeout(temporizadorMensagem);
    if (mensagem.matches(":popover-open")) mensagem.hidePopover();
}

function notificarTexto(titulo, texto, tipo, dialog) {
    const mensagem = document.querySelector("div.mensagem");
    if (!mensagem) return;

    const fechar = () => fecharNotificacao(mensagem);
    fechar();

    const icone = document.createElement("i");
    icone.classList.add("fa-solid", iconesNotificacao[tipo]);
    icone.setAttribute("aria-hidden", "true");

    const conteudo = document.createElement("div");
    conteudo.className = "notificacao-conteudo";
    conteudo.setAttribute("role", tipo === "sucesso" ? "status" : "alert");
    const cabecalho = document.createElement("strong");
    cabecalho.textContent = titulo;
    conteudo.append(cabecalho);
    if (texto) {
        const descricao = document.createElement("p");
        descricao.textContent = texto;
        conteudo.append(descricao);
    }

    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "notificacao-fechar";
    botao.textContent = "×";
    botao.setAttribute("aria-label", "Fechar notificação");
    botao.addEventListener("click", fechar);

    const destino = dialog?.open ? dialog : document.querySelector("main");
    if (mensagem.parentElement !== destino) destino.append(mensagem);
    mensagem.dataset.tipo = tipo;
    mensagem.replaceChildren(icone, conteudo, botao);
    mensagem.showPopover();
    if (tipo === "sucesso") temporizadorMensagem = setTimeout(fechar, 7000);
}

function notificarErroFormulario(form, titulo, erro, nomesCampos = {}) {
    const nome = Object.hasOwn(nomesCampos, erro.campo) ? nomesCampos[erro.campo] : erro.campo;
    const campo = nome && form.elements.namedItem(nome);
    notificarTexto(titulo, erro.message, "erro", form.closest("dialog"));
    formularioComAviso = form;
    if (campo?.willValidate && campo.getClientRects().length) campo.focus();
}

// Usa a ordem dos campos no formulário também para as regras de negócio.
function validarFormulario(form, regras = {}) {
    fecharAvisoFormulario(form);
    const anterior = form.closest("dialog")?.querySelector(".mensagem:popover-open");
    if (anterior) fecharNotificacao(anterior);
    for (const campo of form.elements) {
        if (!campo.willValidate) continue;
        const secao = campo.closest("details:not([open])");
        if (!campo.getClientRects().length && (!secao || campo.closest("[hidden]"))) continue;
        const regra = Object.hasOwn(regras, campo.name) ? regras[campo.name] : undefined;
        const mensagem = campo.validationMessage ||
            (campo.required && !campo.value.trim() ? "Preencha este campo." : regra?.(campo));
        if (!mensagem) continue;
        if (secao) secao.open = true;
        notificarErroFormulario(form, "Confira os dados", { message: mensagem, campo: campo.name });
        return false;
    }
    return true;
}

// Só libera o envio quando o JavaScript da página já pode interceptá-lo.
function prepararFormularioAcesso(form, enviar) {
    const botao = form.querySelector('button[type="submit"]');
    const mensagem = document.getElementById("mensagem");
    if (typeof requisitarJson !== "function" || typeof $ !== "function") return;

    function limparErro() {
        $(mensagem).stop(true, true).hide();
        const campo = form.querySelector('[aria-invalid="true"]');
        campo?.removeAttribute("aria-invalid");
        campo?.removeAttribute("aria-describedby");
    }

    form.addEventListener("input", limparErro);
    form.addEventListener("submit", evento => {
        evento.preventDefault();
        if (botao.disabled) return;
        limparErro();
        enviar();
    });
    document.getElementById("avisoInicializacao").hidden = true;
    botao.disabled = false;
}

function mostrarErroAutenticacao(texto, campo) {
    const mensagem = document.getElementById("mensagem");
    mensagem.textContent = texto;
    $(mensagem).stop(true, true).hide().fadeIn(250);
    if (campo) {
        campo.setAttribute("aria-invalid", "true");
        campo.setAttribute("aria-describedby", mensagem.id);
        campo.focus();
    }
}

// Mantém os nós originais (inclusive ícones) para restaurá-los ao fim da ação.
function iniciarAcaoBotao(botao, texto, sinal) {
    const original = [...botao.childNodes];
    const icone = document.createElement("i");
    icone.className = "fa-solid fa-rotate fa-spin";
    icone.setAttribute("aria-hidden", "true");
    botao.replaceChildren(icone, " " + texto);
    botao.disabled = true;
    botao.setAttribute("aria-busy", "true");

    function restaurar() {
        sinal?.removeEventListener("abort", restaurar);
        // Uma consulta cancelada pode terminar depois da próxima.
        if (botao.firstChild !== icone) return;
        botao.replaceChildren(...original);
        botao.disabled = false;
        botao.removeAttribute("aria-busy");
    }

    sinal?.addEventListener("abort", restaurar);
    return restaurar;
}
