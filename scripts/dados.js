/* 
    Aqui ficam as funções que mexem com os dados do usuário e seu rebanho
*/

var bois = [];

function racaExibida(animal) {
    return animal.racaEstimada ? animal.racaEstimada + " (estimada)" : animal.raca;
}

//Conta algum campo do objeto boi (Raça, tipo ,etc...)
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
        if (erro.status !== 401) {
            notificarTexto("Erro ao carregar o resumo de vacinação", erro.message, "erro");
        }
    }
}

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

        notificarTexto("Erro ao carregar o rebanho", erro.message, "erro");
        return null;
    }
}

// Conta as aplicações que exigem atenção hoje ou já passaram do prazo.
function contVacinaAlerta() {
    const totais = vacinacaoDados.obterResumo()?.totais;
    return totais ? totais["Aplicar hoje"] + totais.Atrasada : null;
}

// Retorna o peso médio dos animais do rebanho
function calcPesoMédio() {
    let Total = 0;

    for(let i=0; i < bois.length; i++) {
        Total += bois[i].peso;
    }

    return bois.length > 0 ? Total / bois.length : 0;
}

// verifica se o id já esta sendo usando por outro boi
function validarID(id) {
    for(let i=0; i < bois.length; i++) {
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

function excluirAnimal(id, motivoSaida) {
    return requisitarJson("/bois/" + encodeURIComponent(id), {
        metodo: "DELETE", dados: { motivoSaida }, mensagem: "Não foi possível remover o animal."
    });
}

function buscarHistoricoAnimal(id, signal) {
    return requisitarJson("/historico/" + encodeURIComponent(id), {
        signal, mensagem: "Não foi possível consultar o histórico."
    });
}

function registrarPesagem(dados) {
    return requisitarJson("/historico", { metodo: "POST", dados, mensagem: "Não foi possível salvar o registro." });
}

//Filtra os bois com base no formulário de filtro
function lerFiltroAnimais() {
    const valor = id => document.getElementById(id).value;

    return {
        nome: valor("nomeFiltroAnimais").trim().toLowerCase(),
        id: valor("idFiltroAnimais").trim().toLowerCase(),
        raca: valor("racaFiltroAnimais").trim().toLowerCase(),
        tipo: valor("tipoFiltroAnimais").trim().toLowerCase(),
        peso: Number(valor("pesoFiltroAnimais").trim()),
        statusVacina: valor("statusVacina")
    };
}

// Seleciona os animais que têm pelo menos uma aplicação no status escolhido.
function Filtrar(animais = bois, filtro = lerFiltroAnimais()) {
    const contagens = vacinacaoDados.obterResumo()?.porAnimal;
    return animais.filter(boi => {
        if (filtro.nome && !boi.nome.toLowerCase().includes(filtro.nome)) return false;
        if (filtro.id && !String(boi.ID).includes(filtro.id)) return false;
        if (filtro.raca && !racaExibida(boi)?.toLowerCase().includes(filtro.raca)) return false;
        if (filtro.tipo && !boi.tipo?.toLowerCase().includes(filtro.tipo)) return false;
        if (filtro.peso > 0 && !(boi.peso >= filtro.peso)) return false;
        return filtro.statusVacina === "Todos" || Boolean(contagens?.get(boi.id)?.[filtro.statusVacina]);
    });
}
