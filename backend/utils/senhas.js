const bcrypt = require("bcrypt");

const hashReferencia = "$2b$10$QUJ.3lVB0HpbQeCiqgwDx.MoTXAji2o3.aZrzZN8ug1ezQyKM5HRC";

function erroSenhaNova(senha) {
    if (typeof senha !== "string" || !senha.trim() || [...senha].length < 12) {
        return "A senha deve ter pelo menos 12 caracteres.";
    }
    if (Buffer.byteLength(senha, "utf8") > 72 || senha.includes("\0")) {
        return "A senha deve ter até 72 bytes e não pode conter caracteres nulos.";
    }
    return null;
}

function ehHash(senha) {
    return typeof senha === "string" && /^\$2[aby]\$\d{2}\$/.test(senha);
}

async function verificarSenha(informada, armazenada) {
    if (!["string", "number"].includes(typeof informada) || !String(informada).trim()) return false;

    const senha = String(informada);
    if (Buffer.byteLength(senha, "utf8") > 72 || senha.includes("\0")) return false;
    if (ehHash(armazenada)) return bcrypt.compare(senha, armazenada);

    // Mantém o custo da verificação quando a conta é inexistente ou legada.
    await bcrypt.compare(senha, hashReferencia);
    return ["string", "number"].includes(typeof armazenada) && String(armazenada) === senha;
}

function gerarHash(senha) {
    return bcrypt.hash(String(senha), 10);
}

module.exports = { erroSenhaNova, ehHash, verificarSenha, gerarHash };
