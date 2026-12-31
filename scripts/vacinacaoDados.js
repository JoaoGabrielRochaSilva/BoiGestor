/*
    Acesso à API e regras de exibição das datas e dos status de vacinação.
*/
const vacinacaoDados = (() => {
    const status = {
        "Em dia": { classe: "span-verde", icone: "fa-regular fa-circle-check", corGrafico: "grafico-dose-em-dia" },
        "Pendente": { classe: "status-vacinacao-pendente", icone: "fa-regular fa-clock", corGrafico: "borda-dose-hoje" },
        "Aplicar hoje": { classe: "status-vacinacao-hoje", icone: "fa-solid fa-calendar-day", corGrafico: "grafico-dose-hoje" },
        "Atrasada": { classe: "span-vermelho", icone: "fa-solid fa-triangle-exclamation", corGrafico: "grafico-dose-atrasada" }
    };
    const fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    let aplicacoesCarregadas;
    let animaisAtivos;
    let resumo;
    let ultimaConsulta;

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

    // Só a primeira dose e as sucessoras de doses aplicadas já têm data na agenda.
    function resumoLote(lote, aplicacoes) {
        const previstas = lote.animais_ids.length * lote.quantidade_doses;
        const aplicadas = aplicacoes.filter(dose => dose.data_aplicacao).length;
        const disponiveis = aplicacoes.filter(estaEmAberto);
        const aguardando = disponiveis.reduce((total, dose) =>
            total + Math.max(0, lote.quantidade_doses - dose.numero_dose), 0);
        const canceladas = previstas - aplicadas - disponiveis.length - aguardando;
        return { previstas, aplicadas, abertas: disponiveis.length, aguardando, canceladas };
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
            // O histórico individual inclui saídas, mas os indicadores representam o rebanho atual.
            if (animaisAtivos.has(aplicacao.boi_id)) totais[situacao]++;
        }
        resumo = { data, totais, porAnimal };
        return resumo;
    }

    // Cria um identificador reaproveitado se o produtor precisar reenviar o mesmo cadastro.
    function gerarIdCadastro() {
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
    }

    function requisitar(caminho = "", metodo = "GET", dados) {
        return requisitarJson("/vacinacao" + caminho, {
            metodo, dados, mensagem: "Não foi possível concluir a operação de vacinação."
        });
    }

    // Valida a resposta antes de preencher as tabelas com o catálogo e o histórico.
    async function carregar() {
        const consulta = Symbol();
        ultimaConsulta = consulta;
        try {
            const dados = await requisitar();
            const { vacinas, lotes, aplicacoes, animais } = dados;
            if (![vacinas, lotes, aplicacoes, animais].every(Array.isArray)) {
                throw new Error("O servidor retornou dados de vacinação incompletos.");
            }
            // Uma leitura anterior do Painel pode terminar depois da consulta da aba Vacinação.
            if (consulta !== ultimaConsulta) return dados;
            aplicacoesCarregadas = aplicacoes;
            animaisAtivos = new Set(animais.map(animal => animal.id));
            resumo = null;
            return dados;
        } catch (erro) {
            // Uma saída já pode ter sido gravada. As contagens anteriores perderam a validade.
            if (consulta === ultimaConsulta) aplicacoesCarregadas = animaisAtivos = resumo = null;
            throw erro;
        }
    }

    // Envia o formulário de cadastro para a rota correspondente.
    function cadastrar(tipo, dados) {
        return requisitar(`/${tipo}`, "POST", dados);
    }

    // Envia a edição do cadastro ou do planejamento à API.
    function editar(tipo, id, dados) {
        return requisitar(`/${tipo}/${encodeURIComponent(id)}`, "PATCH", dados);
    }

    // Arquiva o registro removido da tabela sem apagar o histórico.
    function excluir(tipo, id, revisao) {
        return requisitar(`/${tipo}/${encodeURIComponent(id)}`, "DELETE", { revisao });
    }

    // Vincula a data às referências exibidas ao abrir a dose.
    function atualizarAplicacao(id, campo, data, referencias) {
        return requisitar(`/aplicacoes/${encodeURIComponent(id)}`, "PATCH", { [campo]: data, fuso, ...referencias });
    }

    return {
        status, hoje, formatarData, statusDaAplicacao, estaEmAberto, contarStatus, resumoLote,
        obterResumo, gerarIdCadastro, carregar, cadastrar, editar, excluir, atualizarAplicacao
    };
})();
