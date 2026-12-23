/*
    Formulários da ficha do animal e de lançamento da pesagem.
*/
function lerFichaAnimal(sufixo = "") {
    const valor = id => document.getElementById(id + sufixo).value;
    return {
        nome: valor("nome").trim(),
        ID: valor("id").trim(),
        raca: formatarTexto(valor("raça")),
        tipo: valor("tipo"),
        peso: Number(valor("peso"))
    };
}

function validarFichaAnimal(ficha, dialog, animal) {
    if (!ficha.nome || !ficha.ID || !ficha.raca || !ficha.tipo || !Number.isFinite(ficha.peso) || ficha.peso <= 0) {
        notificarTexto("Dados inválidos", "Preencha todos os campos e informe um peso maior que zero.", 2, dialog);
        return false;
    }
    if (validarID(ficha.ID) && ficha.ID !== String(animal?.ID)) {
        notificarTexto("ID duplicado", `Já tem um animal com o ID #${ficha.ID}.`, 2, dialog);
        return false;
    }
    return true;
}

async function enviarFichaAnimal(dialog, botao, salvar, mensagens, aposSalvar) {
    if (botao.disabled) return;

    const conteudoOriginal = [...botao.childNodes];
    botao.disabled = true;
    dialog.dataset.enviando = "";
    botao.textContent = "Salvando…";

    try {
        const resultado = await salvar();
        if (!resultado?.success) throw new Error("Não foi possível confirmar a alteração.");
        aposSalvar?.();
        dialog.close();
        notificarTexto(mensagens.sucesso, resultado.message, 1, mensagens.destino);
        await atualizarTabela();
    } catch (erro) {
        notificarTexto(mensagens.erro, erro.message, 2, dialog);
    } finally {
        delete dialog.dataset.enviando;
        botao.disabled = false;
        botao.replaceChildren(...conteudoOriginal);
    }
}

function adicionar() {
    const dialog = document.getElementById("adicionarModal");
    const ficha = lerFichaAnimal();
    if (!validarFichaAnimal(ficha, dialog)) return;
    ficha.fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return enviarFichaAnimal(dialog, document.getElementById("btnCadastrar"), () => cadastrarAnimal(ficha), {
        sucesso: "Animal cadastrado", erro: "Erro ao cadastrar animal"
    }, () => dialog.querySelector("form").reset());
}

function salvarEdicaoAnimal() {
    const animal = animalSelecionado;
    if (!pesoEmEdicao || pesoEmEdicao.animalId !== animal?.id) return;

    const dialog = document.getElementById("editarModal");
    const ficha = lerFichaAnimal("Edite");
    if (!validarFichaAnimal(ficha, dialog, animal)) return;

    const { peso, ...dados } = ficha;
    if (peso !== pesoEmEdicao.peso) {
        dados.peso = peso;
        dados.pesoAnterior = pesoEmEdicao.peso;
        dados.pesagemId = pesoEmEdicao.pesagemId;
    }

    return enviarFichaAnimal(dialog, document.getElementById("btnSalvarEdicao"), () => atualizarAnimal(animal.id, dados), {
        sucesso: "Animal atualizado", erro: "Erro ao atualizar animal"
    });
}

function removerAnimal(botao) {
    const animal = animalSelecionado;
    const dialog = document.getElementById("removerModal");
    if (!animal?.id) {
        notificarTexto("Nenhum animal selecionado", "Selecione novamente o animal que deseja remover.", 2, dialog);
        return;
    }

    return enviarFichaAnimal(dialog, botao, () => excluirAnimal(animal.id), {
        sucesso: "Animal removido", erro: "Erro ao remover animal"
    }, () => {
        animalSelecionado = null;
    });
}

document.addEventListener("DOMContentLoaded", () => {
    for (const id of ["adicionarModal", "editarModal", "removerModal", "modalNovoRegistroTempo"]) {
        const dialog = document.getElementById(id);
        const impedirFechamento = evento => {
            if (dialog.hasAttribute("data-enviando")) evento.preventDefault();
        };
        dialog.addEventListener("cancel", impedirFechamento);
        for (const botao of dialog.querySelectorAll('button[command="close"]')) {
            botao.addEventListener("click", impedirFechamento);
        }
    }
    const form = document.getElementById("formNovoRegistroTempo");
    form.addEventListener("submit", async evento => {
        evento.preventDefault();
        const animalId = animalSelecionado?.id;
        const dialog = form.closest("dialog");
        if (!animalId) {
            notificarTexto("Nenhum animal selecionado", "Abra novamente a linha do tempo do animal.", 2, dialog);
            return;
        }

        const dados = {
            boi_id: animalId,
            peso: form.elements.pesoRegistro.value,
            data_alteracao: form.elements.dataRegistro.value
        };
        await enviarFichaAnimal(dialog, document.getElementById("btnSalvarRegistroTempo"), () => registrarPesagem(dados), {
            sucesso: "Pesagem registrada", erro: "Erro ao salvar pesagem", destino: document.getElementById("linhaDoTempo")
        }, () => form.reset());

        if (!dialog.open && animalSelecionado?.id === animalId) {
            animalSelecionado = bois.find(animal => animal.id === animalId) ?? animalSelecionado;
            await linhaDoTempo();
        }
    });
});
