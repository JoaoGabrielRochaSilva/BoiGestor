/*
    Formulários da ficha do animal e de lançamento da pesagem.
*/
function atualizarCampoReproducao(sufixo = "") {
    const tipo = document.getElementById("tipo" + sufixo).value;
    const normalizado = tipo.normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
    const leiteira = ["leite", "leiteira", "leiteiro", "vaca leiteira", "vaca de leite", "lactacao"].includes(normalizado);
    if (!sufixo) lactacaoInterface.atualizarCampos(document.getElementById("tipo").form, leiteira);
    document.getElementById("campoAcompanharReproducao" + sufixo).hidden = !leiteira;
    document.getElementById("acompanharReproducao" + sufixo).disabled = !leiteira;
}

function prepararManejo(form, animal) {
    const { procedencia, dataDesmama, pesoDesmama } = form.elements;
    if (!procedencia) return;
    procedencia.dataset.anterior = animal.id ? animal.procedencia || "" : "";
    procedencia.value = animal.procedencia || "";
    dataDesmama.max = vacinacaoDados.hoje();
    dataDesmama.value = dataDesmama.dataset.anterior = animal.desmama?.data || "";
    pesoDesmama.value = pesoDesmama.dataset.anterior = animal.desmama?.peso ?? "";
    form.querySelector(".manejo-animal").open = Boolean(animal.procedencia || animal.desmama);
}

// Na edição, omitir um campo preserva o valor salvo. Enviar null solicita a remoção.
function lerManejo(form) {
    const { procedencia, dataDesmama, pesoDesmama } = form.elements;
    const dados = {};
    if (procedencia.value !== procedencia.dataset.anterior) dados.procedencia = procedencia.value || null;
    if (dataDesmama.value !== dataDesmama.dataset.anterior || pesoDesmama.value !== pesoDesmama.dataset.anterior) {
        dados.desmama = dataDesmama.value || pesoDesmama.value
            ? { data: dataDesmama.value, peso: pesoDesmama.valueAsNumber } : null;
        dados.fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
    }
    return dados;
}

function lerFichaAnimal(sufixo = "") {
    const valor = id => document.getElementById(id + sufixo).value;
    const reproducao = document.getElementById("acompanharReproducao" + sufixo);
    return {
        ...geneticaInterface.lerFicha(reproducao.form),
        ...lerManejo(reproducao.form),
        ...(!sufixo && !reproducao.disabled ? {
            lactacao: lactacaoInterface.lerInicial(reproducao.form.elements),
            fuso: Intl.DateTimeFormat().resolvedOptions().timeZone
        } : {}),
        nome: valor("nome").trim(),
        ID: valor("id").trim(),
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

    const restaurar = iniciarAcaoBotao(botao, botao.dataset.textoEnvio || "Salvando…");
    dialog.dataset.enviando = "";

    let resultado;
    try {
        resultado = await salvar();
        if (!resultado?.success) throw new Error("Não foi possível confirmar a alteração.");
    } catch (erro) {
        if (["dataDesmama", "pesoDesmama", "procedencia"].includes(erro.campo)) {
            const manejo = dialog.querySelector(".manejo-animal");
            if (manejo) manejo.open = true;
        }
        if (["paiId", "maeId", "nascimento", "sexo"].includes(erro.campo)) {
            const painel = dialog.querySelector("details.familia-animal");
            if (painel) painel.open = true;
        }
        if (botao.form) notificarErroFormulario(botao.form, mensagens.erro, erro, mensagens.campos);
        else notificarTexto(mensagens.erro, erro.message, "erro", dialog);
        return;
    } finally {
        delete dialog.dataset.enviando;
        restaurar();
    }

    const descricao = mensagens.descricao(resultado);
    aposSalvar?.();
    dialog.close();
    notificarTexto(mensagens.sucesso, descricao, "sucesso", mensagens.destino);
    try {
        if (await atualizarTabela()) {
            if (botao.form?.dataset.partoId && QualAba() === "Relatório") await relatorioInterface.abrir();
            return;
        }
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
        ["Sexo", anterior.sexo || "—", atual.sexo || "—"],
        ["Nascimento", anterior.nascimento || "—", atual.nascimento || "—"],
        ["Precisão do nascimento", anterior.precisaoNascimento || "—", atual.precisaoNascimento || "—"],
        ["Procedência", anterior.procedencia || "—", atual.procedencia || "—"],
        ["Filiação paterna", anterior.filiacaoPai || "—", atual.filiacaoPai || "—"],
        ["Filiação materna", anterior.filiacaoMae || "—", atual.filiacaoMae || "—"],
        ["Data da desmama", anterior.desmama?.data || "—", atual.desmama?.data || "—"],
        ["Desmama", anterior.desmama?.peso || "—", atual.desmama?.peso || "—", " kg"],
        ["Peso", pesoAnterior, atual.peso, " kg"],
        ["Acompanhamento reprodutivo", anterior.acompanhar_reproducao === true ? "Ativo" : "Desativado",
            atual.acompanhar_reproducao === true ? "Ativo" : "Desativado"]
    ];
    const exibir = (valor, unidade) => unidade && Number.isFinite(valor)
        ? relatorioDados.medida(valor, unidade.trim()) : valor;
    const alteracoes = campos
        .filter(([, antes, depois]) => String(antes) !== String(depois))
        .map(([rotulo, antes, depois, unidade = ""]) => `${rotulo}: ${exibir(antes, unidade)} → ${exibir(depois, unidade)}`);
    if (JSON.stringify(anterior.composicao ?? null) !== JSON.stringify(atual.composicao ?? null)) {
        alteracoes.push("Composição racial atualizada");
    }
    if ((anterior.paiId ?? null) !== (atual.paiId ?? null)) alteracoes.push("Pai atualizado");
    if ((anterior.maeId ?? null) !== (atual.maeId ?? null)) alteracoes.push("Mãe atualizada");
    return `${identificarAnimal(atual)}. ${alteracoes.join(" · ") || "Os valores da ficha foram mantidos."}`;
}

function adicionar() {
    const dialog = document.getElementById("adicionarModal");
    const botao = document.getElementById("btnCadastrar");
    if (botao.disabled || !validarFichaAnimal(botao.form)) return;
    const ficha = lerFichaAnimal();

    return enviarFichaAnimal(dialog, botao, () => cadastrarAnimal(ficha), {
        sucesso: "Animal cadastrado", erro: "Erro ao cadastrar animal", campos: { ID: "id", raca: "raça" },
        descricao: ({ boi }) => `${identificarAnimal(boi)} entrou no rebanho com peso inicial de ${relatorioDados.medida(boi.peso, "kg")}.`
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
    dados.revisaoGenetica = Number(botao.form.dataset.revisaoGenetica);
    const pesoAnterior = pesoEmEdicao.peso;
    if (peso !== pesoAnterior) {
        dados.peso = peso;
        dados.pesoAnterior = pesoEmEdicao.peso;
        dados.pesagemId = pesoEmEdicao.pesagemId;
        dados.revisaoPesagem = pesoEmEdicao.revisao;
    }

    return enviarFichaAnimal(dialog, botao, () => atualizarAnimal(animal.id, dados), {
        sucesso: "Animal atualizado", erro: "Erro ao atualizar animal",
        campos: { ID: "idEdite", raca: "raçaEdite", nome: "nomeEdite", tipo: "tipoEdite", peso: "pesoEdite" },
        descricao: ({ boi }) => descreverEdicaoAnimal(animal, pesoAnterior, boi)
    });
}

let animalEmSaida;

function removerAnimal(botao) {
    const animal = animalEmSaida;
    const dialog = document.getElementById("removerModal");
    if (!animal?.id) {
        notificarTexto("Nenhum animal selecionado", "Selecione novamente o animal que deseja arquivar.", "erro", dialog);
        return;
    }

    const motivo = document.getElementById("motivoSaida");
    if (!motivo.reportValidity()) return;
    return enviarFichaAnimal(dialog, botao, () => excluirAnimal(animal.id, motivo.value, animal.revisaoGenetica ?? 0), {
        sucesso: "Animal arquivado", erro: "Erro ao arquivar animal",
        descricao: () => `${identificarAnimal(animal)} agora está em Animais → Arquivados.`
    }, () => {
        animalSelecionado = null;
    });
}

let pesagemEmEdicao;

function abrirEdicaoPesagem(registro) {
    pesagemEmEdicao = registro;
    const dialog = document.getElementById("modalNovoRegistroTempo");
    dialog.querySelector("h2 span").textContent = registro ? "Editar pesagem" : "Registrar pesagem";
    dialog.querySelector("p").textContent = registro
        ? "O peso atual da ficha seguirá a pesagem válida mais recente."
        : "Insira a nova medição para atualizar o histórico.";
    const form = dialog.querySelector("form");
    form.elements.dataRegistro.min = animalSelecionado?.nascimento || "";
    form.elements.dataRegistro.max = vacinacaoDados.hoje();
    form.elements.pesoRegistro.value = registro?.peso_pesagem ?? "";
    form.elements.dataRegistro.value = registro
        ? formatarDataHistorico(registro).split("/").reverse().join("-") : vacinacaoDados.hoje();
    if (registro) dialog.showModal();
}

function excluirPesagem(animalId, registro) {
    const dialog = document.getElementById("linhaDoTempo");
    confirmarRemocao({
        titulo: "Excluir pesagem",
        descricao: `Excluir ${relatorioDados.medida(registro.peso_pesagem, "kg")} de ${identificarAnimal(animalSelecionado)} em ${formatarDataHistorico(registro)}? A ficha usará a pesagem válida mais recente.`,
        executar: () => alterarPesagem(animalId, registro),
        atualizar: async () => {
            const atualizou = await atualizarTabela().catch(() => false);
            animalSelecionado = bois?.find(item => item.id === animalId) ?? animalSelecionado;
            if (dialog.open) await linhaDoTempo();
            notificarTexto("Pesagem excluída", atualizou ? "Histórico atualizado." : "Atualize a página para recarregar a ficha.",
                atualizou ? "sucesso" : "aviso", dialog.open ? dialog : undefined);
        }
    });
}

document.addEventListener("DOMContentLoaded", () => {
    document.querySelector('#linhaDoTempo [commandfor="modalNovoRegistroTempo"]').addEventListener("click", () => abrirEdicaoPesagem(null));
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
    document.querySelector('[command="show-modal"][commandfor="removerModal"]').addEventListener("click", () => {
        animalEmSaida = { ...animalSelecionado };
        document.getElementById("identificacaoSaida").textContent = identificarAnimal(animalEmSaida);
    });
    document.getElementById("removerModal").addEventListener("close", () => {
        animalEmSaida = null;
        document.getElementById("motivoSaida").value = "";
    });
    for (const id of ["adicionarModal", "editarModal", "editarDadosGeneticos", "externoGenetica", "removerModal", "modalNovoRegistroTempo"]) {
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
            fuso: Intl.DateTimeFormat().resolvedOptions().timeZone,
            data_alteracao: form.elements.dataRegistro.value
        };
        const registro = pesagemEmEdicao;
        const alteracoes = { peso: Number(dados.peso), fuso: dados.fuso };
        if (registro && dados.data_alteracao !== formatarDataHistorico(registro).split("/").reverse().join("-")) {
            alteracoes.data = dados.data_alteracao;
        }
        const salvar = () => registro ? alterarPesagem(animalId, registro, alteracoes) : registrarPesagem(dados);
        await enviarFichaAnimal(dialog, botao, salvar, {
            sucesso: registro ? "Pesagem corrigida" : "Pesagem registrada", erro: "Erro ao salvar pesagem",
            destino: document.getElementById("linhaDoTempo"),
            campos: { peso: "pesoRegistro", data: "dataRegistro", data_alteracao: "dataRegistro" },
            descricao: () => `${identificarAnimal(animal)} · ${relatorioDados.medida(alteracoes.peso, "kg")} em ${dados.data_alteracao.split("-").reverse().join("/")}.`
        }, () => form.reset());

        if (!dialog.open && animalSelecionado?.id === animalId) {
            animalSelecionado = bois.find(animal => animal.id === animalId) ?? animalSelecionado;
            await linhaDoTempo();
        }
    });
});
