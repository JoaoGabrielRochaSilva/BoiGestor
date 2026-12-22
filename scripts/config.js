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
