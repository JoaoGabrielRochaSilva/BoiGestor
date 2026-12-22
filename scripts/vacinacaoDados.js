/*
    Acesso à API e regras de exibição das datas e dos status de vacinação.
*/
const vacinacaoDados = (() => {
    const status = {
        "Em dia": { classe: "span-verde", icone: "fa-regular fa-circle-check", corGrafico: "#16A34A" },
        "Pendente": { classe: "status-vacinacao-pendente", icone: "fa-regular fa-clock", corGrafico: "#E7C347" },
        "Aplicar hoje": { classe: "status-vacinacao-hoje", icone: "fa-solid fa-calendar-day", corGrafico: "#F08C42" },
        "Atrasada": { classe: "span-vermelho", icone: "fa-solid fa-triangle-exclamation", corGrafico: "#DC2626" }
    };
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let aplicacoesCarregadas;
    let resumo;

    // Mantém as datas como dias civis no fuso do navegador.
    function hoje() {
        const agora = new Date();
        const ano = agora.getFullYear();
        const mes = String(agora.getMonth() + 1).padStart(2, "0");
        const dia = String(agora.getDate()).padStart(2, "0");
        return `${ano}-${mes}-${dia}`;
    }

    // Exibe a data armazenada sem converter o dia para outro fuso.
    function formatarData(data) {
        return data ? data.split("-").reverse().join("/") : "—";
    }

    // Calcula o status da aplicação sem gravar uma cópia que envelhece no banco.
    function statusDaAplicacao(aplicacao, dataAtual) {
        if (aplicacao.data_aplicacao) return "Em dia";
        if (!estaEmAberto(aplicacao)) return "Cancelada";
        if (aplicacao.data_prevista === dataAtual) return "Aplicar hoje";
        if (aplicacao.data_prevista < dataAtual) return "Atrasada";
        return "Pendente";
    }

    // Doses canceladas continuam no histórico sem gerar alertas ou novas ações.
    function estaEmAberto(aplicacao) {
        return !aplicacao.data_aplicacao && !aplicacao.cancelada && !aplicacao.cancelada_em;
    }

    // Conta aplicações por status para um animal ou para o rebanho inteiro.
    function contarStatus(aplicacoes, dataAtual) {
        const totais = Object.fromEntries(Object.keys(status).map(nome => [nome, 0]));
        for (const aplicacao of aplicacoes) {
            const situacao = statusDaAplicacao(aplicacao, dataAtual);
            if (situacao !== "Cancelada") totais[situacao]++;
        }
        return totais;
    }

    // Indexa as aplicações para que tabelas, filtros e cards usem a mesma contagem.
    function obterResumo() {
        if (!aplicacoesCarregadas) return null;
        const data = hoje();
        if (resumo?.data === data) return resumo;

        const totais = contarStatus([], data);
        const porAnimal = new Map();
        for (const aplicacao of aplicacoesCarregadas) {
            const situacao = statusDaAplicacao(aplicacao, data);
            if (situacao === "Cancelada") continue;
            if (!porAnimal.has(aplicacao.boi_id)) porAnimal.set(aplicacao.boi_id, contarStatus([], data));
            porAnimal.get(aplicacao.boi_id)[situacao]++;
            totais[situacao]++;
        }
        resumo = { data, totais, porAnimal };
        return resumo;
    }

    // Cria um identificador reaproveitado se o produtor precisar reenviar o mesmo cadastro.
    function gerarIdCadastro() {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    }

    // Distingue uma operação indisponível de uma falha de sessão ou de servidor.
    function erroDaResposta(resposta, resultado) {
        const { status } = resposta;
        let mensagem = resultado?.message;

        if (!mensagem && status === 401) {
            mensagem = "Entre novamente na sua conta para acessar a vacinação.";
        } else if (!mensagem && (status === 404 || status === 405)) {
            const local = new URL(API_BASE_URL).hostname === "localhost";
            mensagem = local
                ? "O backend local não reconheceu esta operação. Reinicie o backend e recarregue a página."
                : "Esta operação ainda não está disponível na versão publicada do servidor de vacinação.";
        }

        return Object.assign(
            new Error(mensagem || `O servidor retornou uma resposta inesperada para a vacinação (HTTP ${status}).`),
            { status }
        );
    }

    // Envia a sessão do produtor e devolve as mensagens da API aos dialogs.
    async function requisitar(caminho = "", metodo = "GET", dados) {
        if (!obterTokenSessao()) {
            throw Object.assign(new Error("Entre novamente na sua conta para acessar a vacinação."), { status: 401 });
        }

        let resposta;
        try {
            resposta = await requisitarComSessao(`/vacinacao${caminho}`, {
                method: metodo,
                headers: dados === undefined ? undefined : { "Content-Type": "application/json" },
                body: dados === undefined ? undefined : JSON.stringify(dados)
            });
        } catch {
            throw new Error("Não foi possível conectar ao servidor de vacinação.");
        }

        const resultado = await resposta.json().catch(() => null);
        if (!resposta.ok || !resultado) throw erroDaResposta(resposta, resultado);
        return resultado;
    }

    // Valida a resposta antes de preencher as tabelas com o catálogo e o histórico.
    async function carregar() {
        const dados = await requisitar();
        const { vacinas, lotes, aplicacoes, animais } = dados;

        if (![vacinas, lotes, aplicacoes, animais].every(Array.isArray)) {
            throw new Error("O servidor retornou dados de vacinação incompletos.");
        }
        aplicacoesCarregadas = aplicacoes;
        resumo = null;
        return dados;
    }

    // Envia o formulário de cadastro para a rota correspondente.
    function cadastrar(tipo, dados) {
        return requisitar(`/${tipo}`, "POST", dados);
    }

    // Envia a edição do cadastro ou do planejamento à API.
    function editar(tipo, id, dados) {
        return requisitar(`/${tipo}/${id}`, "PATCH", dados);
    }

    // Arquiva o registro removido da tabela sem apagar o histórico.
    function excluir(tipo, id) {
        return requisitar(`/${tipo}/${id}`, "DELETE");
    }

    // Encaminha apenas a data que o produtor está confirmando ou reagendando.
    function atualizarAplicacao(id, campo, data) {
        return requisitar(`/aplicacoes/${id}`, "PATCH", { [campo]: data, fuso });
    }

    return { status, hoje, formatarData, statusDaAplicacao, estaEmAberto, contarStatus, obterResumo, gerarIdCadastro, carregar, cadastrar, editar, excluir, atualizarAplicacao };
})();
