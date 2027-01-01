// Uso exclusivo dos testes de navegador em Node. Nunca carregar na página.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { parse } = require("dotenv");

function contaTeste(ambiente, endereco, ler = () => readFileSync(join(__dirname, "../.env"), "utf8")) {
    const pagina = new URL(endereco);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(pagina.hostname)
        && ["http:", "https:"].includes(pagina.protocol);
    const producao = pagina.origin === "https://joaogabrielrochasilva.github.io"
        && pagina.pathname.startsWith("/BoiGestor/");
    if (!(ambiente === "local" && local) && !(ambiente === "producao" && producao)) {
        throw new Error("O endereço da página não corresponde ao ambiente de teste.");
    }

    // Aceita os nomes antigos com acentos, sem normalizar os valores.
    const linhas = ler().replace(/^(\s*(?:USER|SENHA)_)(PRODUÇ[ÃÂ]O)(?=\s*=)/gmu, "$1PRODUCAO");
    const variaveis = parse(linhas);
    const sufixo = ambiente.toUpperCase();
    const usuario = variaveis["USER_" + sufixo];
    const senha = variaveis["SENHA_" + sufixo];
    if (!usuario?.trim() || !senha?.trim()) throw new Error("Conta de teste incompleta para o ambiente solicitado.");
    return { usuario, senha };
}

module.exports = { contaTeste };
