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
        mostrarErroAutenticacao("Preencha todos os campos obrigatórios.");
        return;
    }

    if (!campos.email.validity.valid) {
        mostrarErroAutenticacao("Informe um e-mail válido.");
        return;
    }

    const rotulo = botao.querySelector("span");
    const rotuloOriginal = rotulo.textContent;
    botao.disabled = true;
    rotulo.textContent = "Cadastrando...";

    try {
        const mensagemPadrao = "Não foi possível cadastrar o usuário.";
        const resultado = await requisitarJson("/usuarios", {
            metodo: "POST", dados, autenticada: false, mensagem: mensagemPadrao
        });
        if (!resultado.success) throw new Error(mensagemPadrao);

        formCadastro.reset();
        window.location.href = "login.html";
    } catch (erro) {
        mostrarErroAutenticacao(erro.message);
    } finally {
        botao.disabled = false;
        rotulo.textContent = rotuloOriginal;
    }
});
