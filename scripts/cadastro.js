const formCadastro = document.getElementById("formCadastro");

formCadastro.addEventListener("submit", async (evento) => {
    evento.preventDefault();

    const botao = formCadastro.querySelector('button[type="submit"]');
    if (botao.disabled) return;

    const mensagem = document.getElementById("mensagem");
    $(mensagem).stop(true, true).hide();

    const campos = formCadastro.elements;
    const dados = {
        nome: campos.nome.value.trim(),
        email: campos.email.value.trim(),
        username: campos.username.value.trim(),
        senha: campos.senha.value
    };

    if (!dados.nome || !dados.email || !dados.username || !dados.senha.trim()) {
        mensagem.textContent = "Preencha todos os campos obrigatórios.";
        aparecerAnimado(mensagem);
        return;
    }

    if (!campos.email.validity.valid) {
        mensagem.textContent = "Informe um e-mail válido.";
        aparecerAnimado(mensagem);
        return;
    }

    const rotulo = botao.querySelector("span");
    const rotuloOriginal = rotulo.textContent;
    botao.disabled = true;
    rotulo.textContent = "Cadastrando...";

    try {
        const resposta = await fetch(`${API_BASE_URL}/usuarios`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(dados)
        });
        const resultado = await resposta.json();

        if (resposta.ok && resultado.success) {
            formCadastro.reset();
            window.location.href = "login.html";
            return;
        }

        mensagem.textContent = resultado.message || "Não foi possível cadastrar o usuário.";
    } catch {
        mensagem.textContent = "Não foi possível cadastrar o usuário.";
    } finally {
        botao.disabled = false;
        rotulo.textContent = rotuloOriginal;
    }

    aparecerAnimado(mensagem);
});
