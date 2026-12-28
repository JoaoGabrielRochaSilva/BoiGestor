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

        localStorage.setItem("sessao_vacinacao", resultado.token);
        window.location.href = "../index.html";
    } catch (erro) {
        mostrarErroAutenticacao(erro.message);
    } finally {
        restaurar();
    }
}

function limparSessaoLocal() {
    localStorage.removeItem("logado");
    localStorage.removeItem("usuario_id");
    localStorage.removeItem("sessao_vacinacao");
    window.location.href = "Login/login.html";
}

async function loginOut() {
    if (obterTokenSessao()) {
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
