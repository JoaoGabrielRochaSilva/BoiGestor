/* 
    Aqui ficam as funções que mexem com os dados do usuário e seu rebanho
*/

var bois = [];

//Conta algum campo do objeto boi (Raça, tipo ,etc...)
function contarPorCampo(campo) {

    const contagem = Object.create(null);

    for (const boi of bois) {

        const valor = typeof boi[campo] === "string" ? boi[campo].trim().toLowerCase() : "";
        if (!valor) continue;

        contagem[valor] = (contagem[valor] || 0) + 1;

    }

    return contagem;
}

//Conta algum status de alimentação no rebanho
function contAlimentacao(status) {
    let total = 0;
    for (const boi of bois) {
        if (boi.alimentacao == status)
            total++;
    }
    return total;
}

//Conta algum status de producao no rebanho
function contProducao(status) {
    let total = 0;
    for (const boi of bois) {
        if (boi.producao == status)
            total++;
    }
    return total;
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
        console.error("Erro ao carregar o resumo de vacinação:", erro.message);
    }
}

//Buscar bois do usuário logado
async function carregarBois() {
    try {
        const resposta = await requisitarComSessao("/bois");

        if (resposta.status === 401) {
            limparSessaoLocal();
            return false;
        }

        if (!resposta.ok) {
            console.log("Erro ao buscar bois:", resposta.statusText);
            bois = [];
            return;
        }

        bois = await resposta.json();
    } catch (error) {
        console.log("Erro ao buscar bois:", error);
        bois = [];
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

    return bois.length > 0 ? Math.trunc(Total / bois.length) : 0;
}

// verifica se o id já esta sendo usando por outro boi
function validarID(id) {
    for(let i=0; i < bois.length; i++) {
        if (id == bois[i].ID)
            return true;
    }
    return false;
}

//Formata o texto dos inputs (Raça e Tipo)
function formatarTexto(texto) {
    return texto
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .map(palavra => palavra.charAt(0).toUpperCase() + palavra.slice(1))
        .join(" ");
}

let cadastrando = false; //Guarda se o banco está realizando o cadastro ou não

//Adiciona um boi no banco (MongoDB, via backend)
async function adicionar() {
    if (cadastrando) {
        return;
    }

    let boiadd = {
        nome: document.getElementById("nome").value.trim(),
        ID: document.getElementById("id").value.trim(),
        raca: formatarTexto(document.getElementById("raça").value),
        tipo: formatarTexto(document.getElementById("tipo").value),
        peso: document.getElementById("peso").value.trim(),

        alimentacao: document.getElementById("alimentacao").value,
        producao: document.getElementById("producao").value
    };

    const peso = Number(boiadd.peso);
    const idDuplicado = validarID(boiadd.ID);

    if (
        boiadd.nome.length === 0 ||
        boiadd.ID.length === 0 ||
        boiadd.raca.length === 0 ||
        boiadd.tipo.length === 0 ||
        boiadd.peso.length === 0 ||
        !Number.isFinite(peso) ||
        peso <= 0 ||
        idDuplicado
    ) {
        const dialog = document.getElementById("adicionarModal");
        if (idDuplicado) {
            notificarTexto("ID duplicado", `Já tem um animal com o ID #${boiadd.ID}.`, 2, dialog);
        } else {
            notificarTexto("Dados inválidos", "Preencha todos os campos e informe um peso válido, maior que zero.", 2, dialog);
        }

    } else {

        cadastrando = true // Bloqueia quando passar da validação
        
        //Bloqueia o botão de cadastro
        const botao = document.getElementById("btnCadastrar");
        if (botao) {
            botao.disabled = true;
            botao.innerHTML = `<i class="fa-solid fa-rotate"></i>Cadastrando...`;
        }

        boiadd.peso = peso;

        try {
            const resposta = await requisitarComSessao("/bois", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(boiadd)
            });

            const resultado = await resposta.json();

            if (!resposta.ok || !resultado.success) {
                console.log(resultado.error || resposta.statusText);
                notificarTexto("Erro ao cadastrar animal", resultado.message || "Não foi possível salvar o animal.", 2, document.getElementById("adicionarModal"));
                return;
            }

            // Limpar inputs
            document.getElementById("nome").value = "";
            document.getElementById("id").value = "";
            document.getElementById("raça").value = "";
            document.getElementById("tipo").value = "";
            document.getElementById("peso").value = "";

            document.getElementById("adicionarModal").close(); //Fechar modal de cadastro
            notificarTexto("Animal Cadastrado! 🐮", `${boiadd.nome} de ID #${boiadd.ID} foi adicionado ao rebanho.`, 1);

            // Atualiza lista local
            await atualizarTabela();

        } catch (error) {
            console.log(error);
            notificarTexto("Erro ao cadastrar animal", "Não foi possível salvar o animal.", 2, document.getElementById("adicionarModal"));
            return;

        } finally {
            // Libera o cadastro mesmo se ocorrer um erro
            cadastrando = false;

            if (botao) {
                botao.disabled = false;
                botao.innerHTML = `<i class="fa-regular fa-square-plus"></i> Cadastrar Animal`;
            }
        }
    }
}


let salvando = false; // Guarda se uma alteração está sendo salva

// Função que salva as alterações do formulário de edição
async function Salvar() {
    const dialog = document.getElementById("editarModal");

    if (salvando) {
        return;
    }

    const nome = document.getElementById("nomeEdite").value.trim();
    const id = document.getElementById("idEdite").value.trim();
    const raca = formatarTexto(document.getElementById("raçaEdite").value);
    const tipo = formatarTexto(document.getElementById("tipoEdite").value);
    const pesoTexto = document.getElementById("pesoEdite").value.trim();
    const peso = Number(pesoTexto);
    const alimentacao = document.getElementById("alimentacaoEdite").value;
    const producao = document.getElementById("producaoEdite").value;

    const idDuplicado = validarID(id) && String(id) !== String(animalSelecionado.ID);

    if (
        nome.length === 0 ||
        id.length === 0 ||
        raca.length === 0 ||
        tipo.length === 0 ||
        pesoTexto.length === 0 ||
        !Number.isFinite(peso) ||
        peso <= 0 ||
        idDuplicado
    ) {
        if (idDuplicado) {
            notificarTexto("ID duplicado", `Já tem um animal com o ID #${id}.`, 2, dialog);
        } else {
            notificarTexto("Dados inválidos", "Preencha todos os campos e informe um peso válido, maior que zero.", 2, dialog);
        }

    } else {
        const indice = bois.indexOf(animalSelecionado);

        if (indice !== -1) {
            const boiAtualizado = {
                nome: nome,
                ID: id,
                raca: raca,
                tipo: tipo,
                peso: peso,
                alimentacao: alimentacao,
                producao: producao
            };

            salvando = true; // Bloqueia novas execuções

            // Bloqueia o botão de salvar
            const botao = document.getElementById("btnSalvarEdicao");

            if (botao) {
                botao.disabled = true;
                botao.innerHTML = '<i class="fa-solid fa-rotate"></i> Salvando...';
            }

            try {
                const resposta = await requisitarComSessao(`/bois/${animalSelecionado.id}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(boiAtualizado)
                });

                const resultado = await resposta.json();

                if (!resposta.ok || !resultado.success) {
                    console.log(resultado.error || resposta.statusText);
                    notificarTexto("Erro ao atualizar animal", resultado.message || "Não foi possível salvar as alterações.", 2, dialog);
                    return;
                }

                // Atualiza a cópia local só depois de confirmar que salvou no banco
                await atualizarTabela();

                // Limpar inputs
                document.getElementById("nomeEdite").value = "";
                document.getElementById("idEdite").value = "";
                document.getElementById("raçaEdite").value = "";
                document.getElementById("tipoEdite").value = "";
                document.getElementById("pesoEdite").value = "";

                dialog.close();
                notificarTexto("Animal Atualizado! 🐮", `${boiAtualizado.nome} de ID #${boiAtualizado.ID} foi alterado.`, 1);

            } catch (error) {
                console.log(error);
                notificarTexto("Erro ao atualizar animal", "Não foi possível salvar as alterações.", 2, dialog);
                return;

            } finally {
                // Libera o salvamento mesmo se ocorrer um erro
                salvando = false;

                if (botao) {
                    botao.disabled = false;
                    botao.innerHTML = `<i class="fa-regular fa-pen-to-square"></i> Salvar Alterações`;
                }
            }
        } else {
            notificarTexto("ID não encontrado", "Selecione o animal novamente.", 2, dialog);
        }
    }
}


//Função que remove um animal do rebanho
async function removerAnimal() {
    const animal = animalSelecionado;
    try {
        const resposta = await requisitarComSessao(`/bois/${animal.id}`, {
            method: "DELETE"
        });

        const resultado = await resposta.json();

        if (!resposta.ok || !resultado.success) {
            console.log(resultado.error || resposta.statusText);
            notificarTexto("Erro ao remover animal", resultado.message || "Não foi possível remover o animal.", 2);
            return;
        }
    } catch (error) {
        console.log(error);
        notificarTexto("Erro ao remover animal", "Não foi possível remover o animal.", 2);
        return;
    }

    // Atualiza a tabela após confirmar a exclusão no banco
    await atualizarTabela();

    notificarTexto("Animal Removido! 🐮", `${animal.nome} de ID #${animal.ID} foi removido do rebanho.`, 1);
}

// Buscar histórico de alterações de um animal
async function buscarHistoricoAnimal(animalId) {
    try {
        const resposta = await requisitarComSessao(`/historico/${animalId}`);

        if (!resposta.ok) {
            throw new Error("Erro ao buscar histórico");
        }

        return await resposta.json();

    } catch (error) {
        console.error("Erro ao buscar histórico:", error);
        throw error;
    }
}

//Cadastra um novo registro de peso no histórico do animal.
function configurarFormularioHistorico() {
    const formRegistroTempo = document.getElementById("formNovoRegistroTempo");

    if (!formRegistroTempo) return;

    formRegistroTempo.addEventListener("submit", async function (event) {
        event.preventDefault();

        const dataForm = document.getElementById("dataRegistro").value;
        const pesoForm = document.getElementById("pesoRegistro").value;
        const dialog = document.getElementById("modalNovoRegistroTempo");

        if (!animalSelecionado || !animalSelecionado.id) {
            notificarTexto("Nenhum animal foi selecionado.", "", 2, dialog);
            return;
        }

        const dadosEnvio = {
            boi_id: animalSelecionado.id,
            peso: pesoForm,
            producao: animalSelecionado.producao,
            alimentacao: animalSelecionado.alimentacao,
            data_alteracao: dataForm,
            tipo_registro: "manual"
        };

        const btnSalvar = document.getElementById("btnSalvarRegistroTempo");

        try {
            btnSalvar.disabled = true;
            btnSalvar.innerHTML = '<i class="fa-solid fa-rotate"></i> Salvando...';

            const resposta = await requisitarComSessao("/historico", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(dadosEnvio)
            });

            const resultado = await resposta.json();

            if (!resposta.ok || !resultado.success) {
                notificarTexto("Erro ao salvar pesagem", resultado.message || "Não foi possível salvar o registro.", 2, dialog);
                return;
            }

            dialog.close();
            notificarTexto("Pesagem registrada!", resultado.message, 1, document.getElementById("linhaDoTempo"));
            formRegistroTempo.reset();

            await linhaDoTempo();

        } catch (erro) {
            console.error("Erro ao cadastrar registro de peso:", erro);
            notificarTexto("Erro ao salvar pesagem", "Não foi possível conectar ao servidor.", 2, dialog);

        } finally {
            btnSalvar.disabled = false;
            btnSalvar.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Salvar Registo';
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    configurarFormularioHistorico();
});

//Filtra os bois com base no formulário de filtro
function lerFiltroAnimais() {
    const valor = id => document.getElementById(id).value;

    return {
        nome: valor("nomeFiltroAnimais").trim().toLowerCase(),
        id: valor("idFiltroAnimais").trim().toLowerCase(),
        raca: valor("racaFiltroAnimais").trim().toLowerCase(),
        tipo: valor("tipoFiltroAnimais").trim().toLowerCase(),
        peso: Number(valor("pesoFiltroAnimais").trim()),
        statusVacina: valor("statusVacina"),
        statusProducao: valor("statusProducao"),
        statusAlimentacao: valor("statusAlimentacao")
    };
}

// Seleciona os animais que têm pelo menos uma aplicação no status escolhido.
function Filtrar(animais = bois, filtro = lerFiltroAnimais()) {
    const contagens = vacinacaoDados.obterResumo()?.porAnimal;
    return animais.filter(boi => {
        if (filtro.nome && !boi.nome.toLowerCase().includes(filtro.nome)) return false;
        if (filtro.id && !String(boi.ID).includes(filtro.id)) return false;
        if (filtro.raca && !boi.raca?.toLowerCase().includes(filtro.raca)) return false;
        if (filtro.tipo && !boi.tipo?.toLowerCase().includes(filtro.tipo)) return false;
        if (filtro.peso > 0 && !(boi.peso >= filtro.peso)) return false;
        if (filtro.statusVacina !== "Todos" && !contagens?.get(boi.id)?.[filtro.statusVacina]) return false;
        if (filtro.statusProducao !== "Todos" && boi.producao !== filtro.statusProducao) return false;
        return filtro.statusAlimentacao === "Todos" || boi.alimentacao === filtro.statusAlimentacao;
    });
}
