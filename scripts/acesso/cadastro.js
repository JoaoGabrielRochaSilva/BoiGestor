const formCadastro = document.getElementById("formCadastro");

prepararFormularioAcesso(formCadastro, async () => {
    const botao = formCadastro.querySelector('button[type="submit"]');
    const campos = formCadastro.elements;
    const dados = {
        nome: campos.nome.value.trim(),
        email: campos.email.value.trim(),
        username: campos.username.value.trim(),
        senha: campos.senha.value
    };

    const vazio = [...formCadastro.querySelectorAll("input[required]")].find(campo => !campo.value.trim());
    if (vazio) {
        mostrarErroAutenticacao("Preencha todos os campos obrigatórios.", vazio);
        return;
    }

    if (!campos.email.validity.valid) {
        mostrarErroAutenticacao("Informe um e-mail válido.", campos.email);
        return;
    }

    const restaurar = iniciarAcaoBotao(botao, "Cadastrando…");

    try {
        const mensagemPadrao = "Não foi possível cadastrar o usuário.";
        const resultado = await requisitarJson("/usuarios", {
            metodo: "POST", dados, autenticada: false, mensagem: mensagemPadrao
        });
        if (!resultado.success) throw new Error(mensagemPadrao);

        formCadastro.reset();
        window.location.href = "login.html";
    } catch (erro) {
        mostrarErroAutenticacao(erro.message, campos.namedItem(erro.campo));
    } finally {
        restaurar();
    }
});
