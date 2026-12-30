/* Consultas, alterações e filtros do rebanho ativo. */

// Uma lista vazia só representa um rebanho consultado com sucesso.
var bois = null;

function racaExibida(animal) {
    return animal.racaEstimada ? animal.racaEstimada + " (estimada)" : animal.raca;
}

// Agrupe pelo texto exibido para distinguir raças declaradas das estimadas.
function contarPorCampo(campo) {
    const contagem = Object.create(null);

    for (const boi of bois) {
        const dado = campo === "raca" ? racaExibida(boi) : boi[campo];
        const valor = typeof dado === "string" ? dado.trim().toLowerCase() : "";
        if (!valor) continue;

        contagem[valor] = (contagem[valor] || 0) + 1;
    }

    return contagem;
}

// Retorna a quantidade de aplicações registradas no status informado.
function contVacinacao(status) {
    return vacinacaoDados.obterResumo()?.totais[status] ?? null;
}

// Carrega o resumo sanitário junto do rebanho ao abrir o sistema.
async function carregarResumoVacinacao() {
    try {
        await vacinacaoDados.carregar();
    } catch (erro) {
        if (erro.status === 401) limparSessaoLocal();
    }
}

// Retorna true para uma lista válida, false para sessão expirada e null para falha recuperável.
async function carregarBois() {
    try {
        const dados = await requisitarJson("/bois", { mensagem: "Não foi possível listar os animais." });
        if (!Array.isArray(dados)) throw new Error("A lista de animais recebida está inválida.");
        bois = dados;
        return true;
    } catch (erro) {
        if (erro.status === 401) {
            limparSessaoLocal();
            return false;
        }

        if (bois) notificarTexto("Erro ao carregar o rebanho", erro.message, "erro");
        return null;
    }
}

// Conta as aplicações que exigem atenção hoje ou já passaram do prazo.
function contVacinaAlerta() {
    const totais = vacinacaoDados.obterResumo()?.totais;
    return totais ? totais["Aplicar hoje"] + totais.Atrasada : null;
}

function calcPesoMédio() {
    let total = 0;

    for (let i = 0; i < bois.length; i++) {
        total += bois[i].peso;
    }

    return bois.length > 0 ? total / bois.length : 0;
}

// O ID de manejo pode vir como número na ficha e como texto no formulário.
function validarID(id) {
    for (let i = 0; i < bois.length; i++) {
        if (id == bois[i].ID)
            return true;
    }
    return false;
}

function cadastrarAnimal(dados) {
    return requisitarJson("/bois", { metodo: "POST", dados, mensagem: "Não foi possível salvar o animal." });
}

function atualizarAnimal(id, dados) {
    return requisitarJson("/bois/" + encodeURIComponent(id), {
        metodo: "PUT", dados, mensagem: "Não foi possível salvar as alterações."
    });
}

function excluirAnimal(id, motivoSaida, revisaoGenetica) {
    return requisitarJson("/bois/" + encodeURIComponent(id), {
        metodo: "DELETE", dados: { motivoSaida, revisaoGenetica }, mensagem: "Não foi possível remover o animal."
    });
}

function buscarHistoricoAnimal(id, signal) {
    return requisitarJson("/historico/" + encodeURIComponent(id), {
        signal, mensagem: "Não foi possível consultar o histórico."
    });
}

function alterarPesagem(boiId, registro, alteracoes) {
    return requisitarJson("/historico/" + encodeURIComponent(boiId) + "/" + encodeURIComponent(registro.id), {
        metodo: alteracoes ? "PUT" : "DELETE",
        dados: { revisao: registro.revisao ?? 0, ...alteracoes },
        mensagem: "Não foi possível alterar a pesagem."
    });
}

function registrarPesagem(dados) {
    return requisitarJson("/historico", { metodo: "POST", dados, mensagem: "Não foi possível salvar o registro." });
}

// Filtra a partir dos valores aplicados, sem depender do formulário aberto.
function Filtrar(animais, campos) {
    if (!campos) return animais;
    const nome = campos.nomeFiltroAnimais.trim().toLowerCase();
    const id = campos.idFiltroAnimais;
    const raca = campos.racaFiltroAnimais.trim().toLowerCase();
    const tipo = campos.tipoFiltroAnimais.trim().toLowerCase();
    const peso = Number(campos.pesoFiltroAnimais);
    const contagens = vacinacaoDados.obterResumo()?.porAnimal;
    return animais.filter(boi => {
        if (nome && !boi.nome.toLowerCase().includes(nome)) return false;
        if (id && !String(boi.ID).includes(id)) return false;
        if (raca && !racaExibida(boi)?.toLowerCase().includes(raca)) return false;
        if (tipo && !boi.tipo?.toLowerCase().includes(tipo)) return false;
        if (peso > 0 && !(boi.peso >= peso)) return false;
        return campos.statusVacina === "Todos" || Boolean(contagens?.get(boi.id)?.[campos.statusVacina]);
    });
}
