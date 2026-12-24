/*
    Configuração da API
    -------------------
    Aqui fica o endereço do nosso backend (o servidor Node.js
    que fala com o MongoDB Atlas).

    - No Live Server em localhost ou 127.0.0.1, usa o backend local na porta 3000.
    - No site publicado, usa o backend hospedado no Render.
*/
const API_BASE_URL = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)
    ? "http://localhost:3000/api"
    : "https://boigestor-backend.onrender.com/api";

// Reutiliza a sessão já emitida no login para acessar as rotas privadas.
function obterTokenSessao() {
    return localStorage.getItem("sessao_vacinacao");
}

function requisitarComSessao(caminho, opcoes = {}) {
    const headers = new Headers(opcoes.headers);
    const token = obterTokenSessao();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(`${API_BASE_URL}${caminho}`, { ...opcoes, headers });
}

// Valida a resposta e preserva a mensagem pública enviada pela API.
async function requisitarJson(caminho, {
    metodo = "GET", dados, signal, autenticada = true,
    mensagem = "Não foi possível concluir a operação."
} = {}) {
    const opcoes = {
        method: metodo,
        signal,
        ...(dados === undefined ? {} : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(dados)
        })
    };

    let resposta;
    try {
        resposta = autenticada
            ? await requisitarComSessao(caminho, opcoes)
            : await fetch(API_BASE_URL + caminho, opcoes);
    } catch (erro) {
        if (signal?.aborted && erro.name === "AbortError") throw erro;
        throw new Error("Não foi possível conectar ao servidor. Tente novamente.");
    }

    if (resposta.ok && resposta.status === 204) return null;

    const resultado = await resposta.json().catch(() => null);
    if (!resposta.ok || resultado === null || resultado.success === false) {
        const descricao = typeof resultado?.message === "string" && resultado.success === false
            ? resultado.message : mensagem;
        const campo = [400, 401, 409, 422].includes(resposta.status) &&
            typeof resultado?.campo === "string" ? resultado.campo : undefined;
        throw Object.assign(new Error(descricao), { status: resposta.status, campo });
    }
    return resultado;
}
