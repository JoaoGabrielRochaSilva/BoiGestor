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
    botao.disabled = true;

    const mensagemPadrao = "Não foi possível realizar o login.";

    try {
        const resposta = await fetch(`${API_BASE_URL}/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ usuario: usuario.value.trim(), senha: senha.value })
        });
        const resultado = await resposta.json();

        if (resposta.ok && resultado.success && resultado.token && resultado.usuario?.id) {
            localStorage.setItem("usuario_id", resultado.usuario.id);
            localStorage.setItem("sessao_vacinacao", resultado.token);
            localStorage.setItem("logado", "true");
            window.location.href = "../index.html";
            return;
        }

        mensagem.textContent = resultado.message || mensagemPadrao;
    } catch {
        mensagem.textContent = mensagemPadrao;
    } finally {
        botao.disabled = false;
    }

    aparecerAnimado(mensagem);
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
            const resposta = await requisitarComSessao("/auth/logout", {
                method: "POST",
                signal: AbortSignal.timeout(5000)
            });

            if (!resposta.ok) {
                const resultado = await resposta.json();
                notificarTexto("Erro ao sair", resultado.message || mensagemPadrao, 2);
                return;
            }
        } catch {
            notificarTexto("Erro ao sair", mensagemPadrao, 2);
            return;
        }
    }

    limparSessaoLocal();
}
