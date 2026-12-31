// A saída é um instante do servidor. Os filtros usam o dia civil do navegador.
const arquivadosDados = (() => {
    const motivos = { venda: "Venda", morte: "Morte", outra: "Outra saída" };

    function diaSaida(instante) {
        if (!instante) return "";
        const data = new Date(instante);
        if (!Number.isFinite(data.getTime())) return "";
        const mes = String(data.getMonth() + 1).padStart(2, "0");
        const dia = String(data.getDate()).padStart(2, "0");
        return `${data.getFullYear()}-${mes}-${dia}`;
    }

    function normalizar(valor) {
        return String(valor ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    }

    function filtrar(animais, { busca = "", motivo, inicio, fim }) {
        const termo = normalizar(busca.trim().replace(/^#/, ""));
        return animais.filter(animal => {
            if (motivo && (animal.motivoSaida || "ausente") !== motivo) return false;
            if ((inicio || fim) && !animal.diaSaida) return false;
            if (inicio && animal.diaSaida < inicio || fim && animal.diaSaida > fim) return false;
            return !termo || [animal.ID, animal.nome, animal.raca, animal.tipo].some(valor => normalizar(valor).includes(termo));
        });
    }

    async function listar(signal) {
        const dados = await requisitarJson("/bois/arquivados", {
            signal, mensagem: "Não foi possível carregar os animais arquivados."
        });
        if (!Array.isArray(dados)) throw new Error("Lista de arquivados inválida.");
        return dados.map(animal => ({ ...animal, diaSaida: diaSaida(animal.arquivadoEm) }));
    }

    function consultar(id, signal) {
        return requisitarJson("/bois/arquivados/" + encodeURIComponent(id), {
            signal, mensagem: "Não foi possível consultar a ficha."
        });
    }

    function referencia(animal) {
        return { id: animal.id, revisaoArquivo: animal.revisaoArquivo ?? 0 };
    }

    async function processarGrupos(acao, animais, signal, progresso) {
        const resultados = [];
        for (let i = 0; i < animais.length; i += 50) {
            const grupo = animais.slice(i, i + 50).map(referencia);
            const resposta = await requisitarJson("/bois/arquivados/" + acao, {
                metodo: "POST", dados: { animais: grupo }, signal
            });
            if (!Array.isArray(resposta) || resposta.length !== grupo.length ||
                resposta.some((item, indice) => item.id !== grupo[indice].id)) {
                throw new Error("Resposta inválida. Atualize a lista antes de tentar novamente.");
            }
            resultados.push(...resposta);
            progresso?.(resultados.length);
        }
        return resultados;
    }

    async function analisar(animais, emLote, signal) {
        const itens = await processarGrupos("analisar-lote", animais, signal);
        const contagem = new Map();
        for (const item of itens) contagem.set(item.ID, (contagem.get(item.ID) ?? 0) + 1);
        return itens.map((item, indice) => {
            const avisos = item.avisos || [];
            const impedimentos = item.erro ? [item.erro] : [];
            if (emLote && !item.erro) {
                impedimentos.push(...avisos);
                if (item.conflitoID) impedimentos.push("ID ausente ou em uso.");
                else if (contagem.get(item.ID) > 1) impedimentos.push("ID repetido na seleção.");
            }
            return { ...item, animal: animais[indice], avisos, impedimentos };
        });
    }

    function restaurar(item, novoID) {
        return requisitarJson("/bois/arquivados/" + item.id + "/restaurar", {
            metodo: "POST", dados: { ...referencia(item.animal), novoID, avisosConfirmados: item.avisos }
        });
    }

    function restaurarLote(animais, progresso) {
        return processarGrupos("restaurar-lote", animais, undefined, progresso);
    }

    async function impactoExclusao(animal, signal) {
        const previa = await requisitarJson("/bois/arquivados/" + encodeURIComponent(animal.id) + "/impacto", {
            signal, mensagem: "Não foi possível verificar os vínculos."
        });
        const totais = previa.quantidades;
        const validos = ["historico", "pesagens", "canceladas", "lotes"].every(campo =>
            Number.isSafeInteger(totais?.[campo]) && totais[campo] >= 0);
        if (previa.id !== animal.id || previa.revisaoArquivo !== (animal.revisaoArquivo ?? 0) ||
            !Array.isArray(previa.bloqueios) || !validos || totais.pesagens > totais.historico) {
            throw new Error("A ficha mudou. Atualize a lista e confira o animal novamente.");
        }
        return previa;
    }

    async function excluirPermanentemente({ id, revisaoArquivo, quantidades }) {
        const resposta = await requisitarJson("/bois/arquivados/" + encodeURIComponent(id), {
            metodo: "DELETE", dados: { id, revisaoArquivo, quantidades, confirmar: true },
            mensagem: "Não foi possível confirmar a exclusão. Confira a lista antes de tentar novamente."
        });
        if (!resposta?.success || resposta.id !== id) throw new Error("Exclusão não confirmada. Confira a lista.");
    }

    return {
        listar, consultar, filtrar, diaSaida, motivos, analisar, restaurar, restaurarLote,
        impactoExclusao, excluirPermanentemente
    };
})();
