/*
    Login e encerramento da sessão do usuário.
*/

document.getElementById("formLogin")?.addEventListener("submit", evento => {
    evento.preventDefault();
    login();
});

async function login() {
    const usuario = document.getElementById("user");
    const senha = document.getElementById("senha");
    const mensagem = document.getElementById("mensagem");
    const botao = usuario.form.querySelector("button");
    if (botao.disabled) return;

    $(mensagem).stop(true, true).hide();
    const restaurar = iniciarAcaoBotao(botao, "Entrando…");

    const mensagemPadrao = "Não foi possível realizar o login.";

    try {
        const resultado = await requisitarJson("/auth/login", {
            metodo: "POST", dados: { usuario: usuario.value.trim(), senha: senha.value },
            autenticada: false, mensagem: mensagemPadrao
        });
        if (!resultado.success || typeof resultado.token !== "string" || !resultado.usuario?.id) {
            throw new Error(mensagemPadrao);
        }

        localStorage.setItem(chaveSessao, resultado.token);
        window.location.href = "../index.html";
    } catch (erro) {
        mostrarErroAutenticacao(erro.message);
    } finally {
        restaurar();
    }
}

let redirecionandoParaLogin = false;

function redirecionarParaLogin() {
    if (redirecionandoParaLogin) return;
    redirecionandoParaLogin = true;
    document.documentElement.hidden = true;
    window.location.replace("Login/login.html");
}

function acompanharSessao() {
    function conferirSessao() {
        if (!sessaoDaPaginaAtiva()) redirecionarParaLogin();
    }

    window.addEventListener("storage", evento => {
        if (evento.storageArea === localStorage && (evento.key === chaveSessao || evento.key === null)) {
            conferirSessao();
        }
    });
    document.addEventListener("visibilitychange", conferirSessao);

    // Uma página suspensa no histórico pode perder o evento de saída de outra aba.
    window.addEventListener("pagehide", evento => {
        if (evento.persisted) document.documentElement.hidden = true;
    });
    window.addEventListener("pageshow", () => {
        conferirSessao();
        if (!redirecionandoParaLogin) document.documentElement.hidden = false;
    });
}

function limparSessaoLocal() {
    // Uma resposta atrasada de logout ou de sessão expirada não invalida um novo login.
    if (sessaoDaPaginaAtiva()) {
        localStorage.removeItem("logado");
        localStorage.removeItem("usuario_id");
        localStorage.removeItem(chaveSessao);
    }
    redirecionarParaLogin();
}

async function loginOut() {
    if (sessaoDaPaginaAtiva()) {
        const mensagemPadrao = "Não foi possível encerrar a sessão. Tente novamente.";

        try {
            await requisitarJson("/auth/logout", {
                metodo: "POST", signal: AbortSignal.timeout(5000), mensagem: mensagemPadrao
            });
        } catch (erro) {
            notificarTexto("Erro ao sair", erro.message, "erro");
            return;
        }
    }

    limparSessaoLocal();
}
