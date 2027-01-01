/* Familiares fora do rebanho e consultas sobre a árvore da conta. */
const geneticaDados = (() => {
    function listarRacas() {
        return requisitarJson("/bois/racas", { mensagem: "Não foi possível carregar as raças." });
    }

    function familiares() {
        return requisitarJson("/bois/genealogia", { mensagem: "Não foi possível carregar os familiares." });
    }

    function atualizarGenetica(id, dados) {
        return requisitarJson("/bois/" + encodeURIComponent(id) + "/genealogia", {
            metodo: "PATCH", dados, mensagem: "Não foi possível atualizar os dados genéticos."
        });
    }

    function atualizarExterno(id, dados) {
        return requisitarJson("/bois/genealogia/" + encodeURIComponent(id), {
            metodo: "PUT", dados, mensagem: "Não foi possível atualizar o animal externo."
        });
    }

    function desvincular(cria, campo, familiar) {
        return requisitarJson("/bois/" + encodeURIComponent(cria.id) + "/genealogia/" + campo + "/" + encodeURIComponent(familiar.id), {
            metodo: "DELETE", dados: { externo: cria.origem === "externo", revisaoGenetica: cria.revisaoGenetica ?? 0 },
            mensagem: "Não foi possível remover a filiação."
        });
    }

    function excluirExterno(familiar) {
        return requisitarJson("/bois/genealogia/" + encodeURIComponent(familiar.id), {
            metodo: "DELETE", dados: { revisaoGenetica: familiar.revisaoGenetica ?? 0 },
            mensagem: "Não foi possível excluir o familiar."
        });
    }

    function desempenho(ano, signal) {
        const parametros = new URLSearchParams({ ano, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone });
        return requisitarJson("/bois/genealogia/desempenho?" + parametros, {
            signal, mensagem: "Não foi possível consultar o desempenho dos descendentes."
        });
    }

    function composicao(id, signal) {
        return requisitarJson("/bois/genealogia/" + encodeURIComponent(id) + "/composicao", {
            signal, mensagem: "Não foi possível consultar a composição racial."
        });
    }

    function simular(paiId, maeId, signal) {
        const parametros = new URLSearchParams({ paiId, maeId });
        return requisitarJson("/bois/cruzamento?" + parametros, {
            signal, mensagem: "Não foi possível analisar o cruzamento."
        });
    }

    function calcular(pai, mae, signal, vinculos = {}) {
        return requisitarJson("/bois/calculadora", {
            metodo: "POST", dados: { pai, mae, ...vinculos }, signal, mensagem: "Não foi possível calcular a composição."
        });
    }

    function idade(nascimento, hoje) {
        if (!nascimento || nascimento > hoje) return "";
        const [ano, mes, dia] = nascimento.split("-").map(Number);
        const [anoAtual, mesAtual, diaAtual] = hoje.split("-").map(Number);
        const meses = (anoAtual - ano) * 12 + mesAtual - mes - Number(diaAtual < dia);
        if (meses < 1) {
            const dias = (Date.parse(hoje) - Date.parse(nascimento)) / 86400000;
            return dias === 1 ? "1 dia" : dias + " dias";
        }
        const anos = Math.floor(meses / 12);
        const restantes = meses % 12;
        const partes = [];
        if (anos) partes.push(anos === 1 ? "1 ano" : anos + " anos");
        if (restantes) partes.push(restantes === 1 ? "1 mês" : restantes + " meses");
        return partes.join(" e ");
    }

    function descendentes(id, animais) {
        const filhos = new Map();
        for (const animal of animais) {
            for (const vinculo of [animal.paiId, animal.maeId]) {
                if (!vinculo) continue;
                if (!filhos.has(vinculo)) filhos.set(vinculo, []);
                filhos.get(vinculo).push(animal);
            }
        }
        const vistos = new Set([id]);
        const geracoes = [];
        let atuais = [id];
        while (atuais.length) {
            const proxima = [];
            for (const familiar of atuais) {
                for (const cria of filhos.get(familiar) || []) {
                    if (vistos.has(cria.id)) continue;
                    vistos.add(cria.id);
                    proxima.push(cria);
                }
            }
            if (proxima.length) geracoes.push(proxima);
            atuais = proxima.map(item => item.id);
        }
        return geracoes;
    }

    // O histórico vem do mais recente ao mais antigo. Não atravesse ciclos anteriores.
    function sugerirPai(eventos, parto) {
        const candidatos = [];
        for (const evento of eventos) {
            if (evento.data >= parto.data) continue;
            if (evento.tipo === "parto" || evento.resultado === "negativa") break;
            if (evento.tipo === "cobertura") candidatos.push(evento.reprodutorId);
        }
        return candidatos.length === 1 ? candidatos[0] : null;
    }

    return {
        desvincular, excluirExterno, listarRacas, familiares, idade, desempenho, atualizarGenetica,
        atualizarExterno, descendentes, sugerirPai, composicao, simular, calcular
    };
})();
