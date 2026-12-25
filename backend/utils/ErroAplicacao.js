// Erro de negócio com mensagem que pode ser exibida ao usuário.
class ErroAplicacao extends Error {
    constructor(status, mensagem, campo) {
        super(mensagem);
        this.status = status;
        this.campo = campo;
    }
}

module.exports = { ErroAplicacao };
