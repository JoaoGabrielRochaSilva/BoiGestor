/*
    Formulários da ficha do animal e de lançamento da pesagem.
*/
function atualizarCampoReproducao(sufixo = "") {
    const tipo = document.getElementById("tipo" + sufixo).value;
    const normalizado = tipo.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
    const leiteira = ["leite", "leiteira", "leiteiro", "vaca leiteira", "vaca de leite", "lactacao"].includes(normalizado);
    document.getElementById("campoAcompanharReproducao" + sufixo).hidden = !leiteira;
    document.getElementById("acompanharReproducao" + sufixo).disabled = !leiteira;
}

function lerFichaAnimal(sufixo = "") {
    const valor = id => document.getElementById(id + sufixo).value;
    const reproducao = document.getElementById("acompanharReproducao" + sufixo);
    return {
        nome: valor("nome").trim(),
        ID: valor("id").trim(),
        raca: formatarTexto(valor("raça")),
        tipo: valor("tipo"),
        peso: Number(valor("peso")),
        acompanhar_reproducao: !reproducao.disabled && reproducao.checked
    };
}

function validarFichaAnimal(form, sufixo = "", animal) {
    return validarFormulario(form, {
        ["id" + sufixo]: campo => {
            if (validarID(campo.value) && campo.value !== String(animal?.ID)) {
                return `Já tem um animal com o ID #${campo.value}.`;
            }
        },
        ["peso" + sufixo]: campo => campo.valueAsNumber === 0 ? "Informe um peso maior que zero." : null
    });
}

async function enviarFichaAnimal(dialog, botao, salvar, mensagens, aposSalvar) {
    if (botao.disabled) return;

    const conteudoOriginal = [...botao.childNodes];
    botao.disabled = true;
    dialog.dataset.enviando = "";
    botao.textContent = "Salvando…";

    let resultado;
    try {
        resultado = await salvar();
        if (!resultado?.success) throw new Error("Não foi possível confirmar a alteração.");
    } catch (erro) {
        if (botao.form) notificarErroFormulario(botao.form, mensagens.erro, erro, mensagens.campos);
        else notificarTexto(mensagens.erro, erro.message, "erro", dialog);
        return;
    } finally {
        delete dialog.dataset.enviando;
        botao.disabled = false;
        botao.replaceChildren(...conteudoOriginal);
    }

    const descricao = mensagens.descricao(resultado);
    aposSalvar?.();
    dialog.close();
    notificarTexto(mensagens.sucesso, descricao, "sucesso", mensagens.destino);
    try {
        if (await atualizarTabela()) return;
    } catch {
        // A gravação já foi confirmada pela API.
    }
    notificarTexto(mensagens.sucesso, descricao + " Atualize a página para recarregar o rebanho.", "aviso",
        mensagens.destino);
}

function identificarAnimal(animal) {
    return `${animal.nome} (#${animal.ID})`;
}

function descreverEdicaoAnimal(anterior, pesoAnterior, atual) {
    const campos = [
        ["Nome", anterior.nome, atual.nome],
        ["ID", anterior.ID, atual.ID],
        ["Raça", anterior.raca, atual.raca],
        ["Tipo", anterior.tipo, atual.tipo],
        ["Peso", pesoAnterior, atual.peso, " kg"],
        ["Acompanhamento reprodutivo", anterior.acompanhar_reproducao === true ? "Ativo" : "Desativado",
            atual.acompanhar_reproducao === true ? "Ativo" : "Desativado"]
    ];
    const alteracoes = campos
        .filter(([, antes, depois]) => String(antes) !== String(depois))
        .map(([rotulo, antes, depois, unidade = ""]) => `${rotulo}: ${antes}${unidade} → ${depois}${unidade}`);
    return `${identificarAnimal(atual)}. ${alteracoes.join(" · ") || "Os valores da ficha foram mantidos."}`;
}

function adicionar() {
    const dialog = document.getElementById("adicionarModal");
    const botao = document.getElementById("btnCadastrar");
    if (botao.disabled || !validarFichaAnimal(botao.form)) return;
    const ficha = lerFichaAnimal();
    ficha.fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;

    return enviarFichaAnimal(dialog, botao, () => cadastrarAnimal(ficha), {
        sucesso: "Animal cadastrado", erro: "Erro ao cadastrar animal", campos: { ID: "id", raca: "raça" },
        descricao: ({ boi }) => `${identificarAnimal(boi)} entrou no rebanho com peso inicial de ${boi.peso} kg.`
    }, () => dialog.querySelector("form").reset());
}

function salvarEdicaoAnimal() {
    const animal = animalSelecionado;
    const dialog = document.getElementById("editarModal");
    if (!pesoEmEdicao || pesoEmEdicao.animalId !== animal?.id) {
        notificarTexto("Ficha indisponível", "Abra a ficha do animal novamente para editar os dados.", "erro", dialog);
        return;
    }
    const botao = document.getElementById("btnSalvarEdicao");
    if (botao.disabled || !validarFichaAnimal(botao.form, "Edite", animal)) return;
    const ficha = lerFichaAnimal("Edite");

    const { peso, ...dados } = ficha;
    const pesoAnterior = pesoEmEdicao.peso;
    if (peso !== pesoAnterior) {
        dados.peso = peso;
        dados.pesoAnterior = pesoEmEdicao.peso;
        dados.pesagemId = pesoEmEdicao.pesagemId;
    }

    return enviarFichaAnimal(dialog, botao, () => atualizarAnimal(animal.id, dados), {
        sucesso: "Animal atualizado", erro: "Erro ao atualizar animal",
        campos: { ID: "idEdite", raca: "raçaEdite", nome: "nomeEdite", tipo: "tipoEdite", peso: "pesoEdite" },
        descricao: ({ boi }) => descreverEdicaoAnimal(animal, pesoAnterior, boi)
    });
}

function removerAnimal(botao) {
    const animal = animalSelecionado;
    const dialog = document.getElementById("removerModal");
    if (!animal?.id) {
        notificarTexto("Nenhum animal selecionado", "Selecione novamente o animal que deseja remover.", "erro", dialog);
        return;
    }

    return enviarFichaAnimal(dialog, botao, () => excluirAnimal(animal.id), {
        sucesso: "Animal removido", erro: "Erro ao remover animal",
        descricao: () => `${identificarAnimal(animal)} saiu da lista do rebanho.`
    }, () => {
        animalSelecionado = null;
    });
}

document.addEventListener("DOMContentLoaded", () => {
    for (const [id, salvar] of [["btnCadastrar", adicionar], ["btnSalvarEdicao", salvarEdicaoAnimal]]) {
        document.getElementById(id).form.addEventListener("submit", evento => {
            evento.preventDefault();
            salvar();
        });
    }
    for (const sufixo of ["", "Edite"]) {
        const tipo = document.getElementById("tipo" + sufixo);
        tipo.addEventListener("change", () => atualizarCampoReproducao(sufixo));
        tipo.form.addEventListener("reset", () => queueMicrotask(() => atualizarCampoReproducao(sufixo)));
        atualizarCampoReproducao(sufixo);
    }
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
        const botao = document.getElementById("btnSalvarRegistroTempo");
        if (botao.disabled || !validarFormulario(form)) return;
        const animal = animalSelecionado;
        const animalId = animal?.id;
        const dialog = form.closest("dialog");
        if (!animalId) {
            notificarTexto("Nenhum animal selecionado", "Abra novamente a linha do tempo do animal.", "erro", dialog);
            return;
        }

        const dados = {
            boi_id: animalId,
            peso: form.elements.pesoRegistro.value,
            data_alteracao: form.elements.dataRegistro.value
        };
        await enviarFichaAnimal(dialog, botao, () => registrarPesagem(dados), {
            sucesso: "Pesagem registrada", erro: "Erro ao salvar pesagem", destino: document.getElementById("linhaDoTempo"),
            campos: { peso: "pesoRegistro", data_alteracao: "dataRegistro" },
            descricao: ({ historico }) =>
                `${identificarAnimal(animal)} · ${historico.peso_pesagem} kg em ${formatarDataHistorico(historico)}.`
        }, () => form.reset());

        if (!dialog.open && animalSelecionado?.id === animalId) {
            animalSelecionado = bois.find(animal => animal.id === animalId) ?? animalSelecionado;
            await linhaDoTempo();
        }
    });
});
