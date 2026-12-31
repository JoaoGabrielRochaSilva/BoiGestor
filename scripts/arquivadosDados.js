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

    return { listar, consultar, filtrar, diaSaida, motivos };
})();
