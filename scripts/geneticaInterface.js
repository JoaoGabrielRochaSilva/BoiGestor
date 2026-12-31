const geneticaInterface = (() => {
    const $id = id => document.getElementById(id);
    const camposExternos = {
        nome: "Nome", ID: "Identificação", fazenda: "Fazenda de origem",
        registro: "Registro genealógico", central: "Central de sêmen", observacao: "Observações"
    };
    let animais = new Map();
    let selecionado;
    let consulta;

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    function nome(animal) {
        const identificacao = [animal.nome, String(animal.ID ?? "") && "#" + animal.ID].filter(Boolean).join(" · ");
        return identificacao || [animal.raca || animal.registro || animal.fazenda || "Externo", animal.id.slice(-6)].join(" · ");
    }

    function origem(animal) {
        if (animal.origem === "externo") return "Externo";
        if (animal.origem === "arquivado") return "Arquivado";
        return "Rebanho";
    }

    function opcoes(select, lista, valor, inicial) {
        select.replaceChildren();
        if (inicial) select.add(new Option(inicial, ""));
        for (const grupo of ["Rebanho", "Externo", "Arquivado"]) {
            const itens = lista.filter(item => origem(item) === grupo);
            if (!itens.length) continue;
            const bloco = document.createElement("optgroup");
            bloco.label = grupo;
            itens.sort((a, b) => nome(a).localeCompare(nome(b), "pt-BR"));
            for (const item of itens) bloco.append(new Option(nome(item), item.id));
            select.append(bloco);
        }
        if (valor && lista.some(item => item.id === valor)) select.value = valor;
    }

    function camposFamiliar(prefixo, titulo) {
        const grupo = elemento("fieldset", "", "campos-genetica");
        grupo.append(elemento("legend", titulo));
        for (const [chave, rotulo] of Object.entries(camposExternos)) {
            const label = elemento("label", rotulo);
            const campo = document.createElement("input");
            campo.name = prefixo + chave;
            campo.maxLength = chave === "observacao" ? 300 : 100;
            label.append(campo);
            grupo.append(label);
        }
        grupo.append(composicaoInterface.criar(prefixo || "externo", "Raça (opcional)", prefixo + "raca"));
        return grupo;
    }

    function lerExterno(form, prefixo) {
        const dados = Object.fromEntries(Object.keys(camposExternos).map(chave =>
            [chave, form.elements[prefixo + chave].value.trim()]));
        const { raca, composicao, mudou } = composicaoInterface.lerFicha(form, prefixo || "externo");
        if (mudou) Object.assign(dados, { raca, composicao });
        return dados;
    }

    function lerGenealogia(form) {
        const { sexo, nascimento, paiId, maeId, precisaoNascimento, filiacaoPai, filiacaoMae } = form.elements;
        const dados = {};
        if (!sexo.disabled && sexo.value !== sexo.dataset.anterior) dados.sexo = sexo.value || null;
        if (nascimento.value !== nascimento.dataset.anterior) dados.nascimento = nascimento.value || null;
        for (const campo of [paiId, maeId]) {
            if (campo.disabled) {
                // A matriz já é conhecida quando o cadastro começa em um parto.
                if (campo.dataset.parto) dados[campo.name] = campo.dataset.parto;
            } else if (campo.value !== campo.dataset.anterior) {
                dados[campo.name] = campo.value === "novo" ? lerExterno(form, campo.name) : campo.value || null;
            }
        }
        for (const [campo, classe] of [[nascimento, precisaoNascimento], [paiId, filiacaoPai], [maeId, filiacaoMae]]) {
            if (!classe.disabled && (campo.name in dados || classe.value !== classe.dataset.anterior)) {
                dados[classe.name] = classe.value || null;
            }
        }
        if (dados.nascimento || form.closest("dialog").id === "adicionarModal") {
            dados.fuso = Intl.DateTimeFormat().resolvedOptions().timeZone;
        }
        if (form.dataset.partoId) dados.partoId = form.dataset.partoId;
        return dados;
    }

    function lerFicha(form) {
        const dados = lerGenealogia(form);
        const { raca, composicao, mudou } = composicaoInterface.lerFicha(form, "animal");
        if (mudou || form.closest("dialog").id !== "editarDadosGeneticos") dados.raca = raca;
        if (mudou) dados.composicao = composicao;
        return dados;
    }

    // A estimativa é só para consulta. Não preenche percentuais declarados pelo produtor.
    function preverCria(form) {
        const painel = form.querySelector(".previa-cria");
        painel.consulta?.abort();
        clearTimeout(painel.espera);
        painel.replaceChildren();
        const { paiId, maeId } = form.elements;
        if (paiId.disabled || maeId.disabled || (!paiId.value && !maeId.value)) return;
        const controle = new AbortController();
        painel.consulta = controle;
        const externo = campo => campo.value === "novo" ? composicaoInterface.ler(form, campo.name) : null;
        const id = campo => campo.value && campo.value !== "novo" ? campo.value : null;
        painel.espera = setTimeout(async () => {
            try {
                const vinculos = { paiId: id(paiId), maeId: id(maeId) };
                const pai = externo(paiId);
                const mae = externo(maeId);
                const dados = !pai && !mae && !vinculos.paiId && !vinculos.maeId
                    ? { racas: [], desconhecido: 100 }
                    : await geneticaDados.calcular(pai, mae, controle.signal, vinculos);
                if (!controle.signal.aborted) composicaoInterface.mostrar(painel, dados, "Estimativa pelos pais selecionados");
            } catch (erro) {
                if (!controle.signal.aborted) painel.textContent = "Estimativa indisponível. " + erro.message;
            }
        }, 200);
    }

    function montarFicha(dialog) {
        const painel = dialog.querySelector(".familia-animal");
        const campos = { adicionarModal: "raça", editarModal: "raçaEdite", editarDadosGeneticos: "raçaGenetica" };
        const form = dialog.querySelector("form");
        if (campos[dialog.id]) painel.before(composicaoInterface.criar("animal", "Raça", campos[dialog.id]));
        if (["adicionarModal", "editarModal"].includes(dialog.id)) {
            painel.after($id("camposManejo").content.cloneNode(true));
        }
        painel.append($id("camposGenealogia").content.cloneNode(true));
        const { sexo, nascimento, precisaoNascimento } = form.elements;
        if (dialog.id === "externoGenetica") sexo.disabled = sexo.parentElement.hidden = true;
        nascimento.onchange = () => {
            painel.querySelector(".sugerir-pai").hidden = true;
            precisaoNascimento.disabled = !nascimento.value;
            if (!nascimento.value) precisaoNascimento.value = "";
            else if (!precisaoNascimento.value) precisaoNascimento.value = "conhecido";
        };
        for (const [campo, titulo] of [["paiId", "Pai externo"], ["maeId", "Mãe externa"]]) {
            const select = form.elements[campo];
            const classe = campo === "paiId" ? form.elements.filiacaoPai : form.elements.filiacaoMae;
            const grupo = camposFamiliar(campo, titulo + " · informe ao menos um dado");
            painel.append(grupo);
            if (dialog.id === "adicionarModal") grupo.oninput = () => preverCria(form);
            select.onchange = () => {
                grupo.hidden = grupo.disabled = select.value !== "novo";
                classe.disabled = select.disabled || !select.value;
                classe.value = select.value === select.dataset.anterior ? classe.dataset.anterior :
                    select.value ? "informada" : "";
                painel.querySelector(".sugerir-pai").hidden = true;
                if (dialog.id === "adicionarModal") preverCria(form);
            };
        }
    }

    async function prepararFicha(dialog, animal = {}, sugestao) {
        const form = dialog.querySelector("form");
        const painel = form.querySelector(".familia-animal");
        form.dataset.revisaoGenetica = animal.revisaoGenetica ?? 0;
        if (dialog.id === "adicionarModal") form.dataset.partoId = animal.partoId || "";
        const aviso = painel.querySelector("[role=status]");
        const aceitar = painel.querySelector(".sugerir-pai");
        const { sexo, nascimento, paiId, maeId } = form.elements;
        // O mesmo diálogo pode ser reaberto para outro animal antes de a lista de familiares chegar.
        const pedido = Symbol();
        painel.consulta = pedido;
        if (dialog.id !== "externoGenetica") composicaoInterface.preencher(form, "animal", animal.composicao, animal.raca);
        prepararManejo(form, animal);
        for (const classe of [form.elements.precisaoNascimento, form.elements.filiacaoPai, form.elements.filiacaoMae]) {
            classe.dataset.anterior = animal.id ? animal[classe.name] || "" : "";
            classe.value = animal[classe.name] || "";
        }
        if (painel.matches("details")) painel.open = Boolean(animal.maeId || animal.paiId || (!sexo.disabled && animal.sexo) || animal.nascimento);
        sexo.dataset.anterior = animal.id ? animal.sexo || "" : "";
        nascimento.dataset.anterior = animal.id ? animal.nascimento || "" : "";
        sexo.value = animal.sexo || "";
        nascimento.max = vacinacaoDados.hoje();
        nascimento.value = animal.nascimento || "";
        form.elements.precisaoNascimento.disabled = !nascimento.value;
        aceitar.hidden = true;
        aviso.textContent = "Carregando familiares…";
        for (const campo of [paiId, maeId]) {
            composicaoInterface.preencher(form, campo.name, null);
            const busca = campo === paiId ? form.elements.buscaPai : form.elements.buscaMae;
            busca.value = "";
            busca.disabled = campo.disabled = true;
            campo.dataset.anterior = animal.id ? animal[campo.name] || "" : "";
            campo.dataset.parto = !animal.id && campo === maeId ? animal.maeId || "" : "";
            campo.replaceChildren();
            const vinculo = bois.find(item => item.id === animal[campo.name]);
            if (vinculo) campo.add(new Option(nome(vinculo), vinculo.id));
            campo.onchange();
            for (const chave of Object.keys(camposExternos)) form.elements[campo.name + chave].value = "";
        }
        try {
            const familiares = await geneticaDados.familiares();
            if (painel.consulta !== pedido) return;
            const todos = [...bois, ...familiares];
            const excluidos = new Set([animal.id]);
            if (animal.id) {
                for (const geracao of geneticaDados.descendentes(animal.id, todos)) {
                    for (const cria of geracao) excluidos.add(cria.id);
                }
            }
            const lista = todos.filter(item => !excluidos.has(item.id));
            for (const campo of [paiId, maeId]) {
                const pai = campo === paiId;
                const valor = animal[campo.name];
                const papelOposto = new Set(todos.map(item => pai ? item.maeId : item.paiId));
                const permitidos = lista.filter(item => {
                    if (item.id === valor) return true;
                    if (papelOposto.has(item.id)) return false;
                    if (item.sexo) return item.sexo === (pai ? "Macho" : "Fêmea");
                    return pai ? !["Matriz", "Leiteira"].includes(item.tipo) : item.tipo !== "Reprodutor";
                });
                const busca = pai ? form.elements.buscaPai : form.elements.buscaMae;
                const normalizar = texto => texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
                function filtrarFamiliares(atual) {
                    const termo = normalizar(busca.value.trim());
                    const opcoesFiltradas = permitidos.filter(item => normalizar(nome(item)).includes(termo));
                    const rotulo = termo && !opcoesFiltradas.length ? "Nenhum resultado" : pai ? "Desconhecido" : "Desconhecida";
                    // Filtrar não desfaz um vínculo já escolhido.
                    const escolhido = permitidos.find(item => item.id === atual);
                    if (escolhido && !opcoesFiltradas.includes(escolhido)) opcoesFiltradas.push(escolhido);
                    opcoes(campo, opcoesFiltradas, atual, rotulo);
                    campo.add(new Option("+ Cadastrar animal externo", "novo"));
                    if (atual === "novo") campo.value = atual;
                }
                busca.oninput = () => filtrarFamiliares(campo.value);
                filtrarFamiliares(valor);
                if (valor && campo.value !== valor) throw new Error("Atualize a página para conferir os vínculos.");
                busca.disabled = campo.disabled = false;
                campo.onchange();
                if (animal[campo.name]) {
                    const classe = pai ? form.elements.filiacaoPai : form.elements.filiacaoMae;
                    classe.value = animal[classe.name] || "";
                }
            }
            aviso.textContent = "";
            const candidato = lista.find(item => item.id === sugestao);
            if (candidato && [...paiId.options].some(item => item.value === sugestao)) {
                aceitar.textContent = "Usar pai sugerido pelo evento reprodutivo · " + nome(candidato);
                aceitar.hidden = false;
                aceitar.onclick = () => {
                    form.elements.buscaPai.value = "";
                    form.elements.buscaPai.oninput();
                    paiId.value = sugestao;
                    paiId.onchange();
                    form.elements.filiacaoPai.value = "presumida";
                };
            }
        } catch (erro) {
            if (painel.consulta !== pedido) return;
            aviso.textContent = erro.message + (maeId.dataset.parto
                ? " A mãe do parto será mantida." : " Os vínculos existentes serão mantidos.");
            form.elements.buscaPai.disabled = form.elements.buscaMae.disabled = true;
            form.elements.filiacaoPai.disabled = form.elements.filiacaoMae.disabled = true;
            paiId.disabled = maeId.disabled = true;
        }
    }

    function cadastrarCria(maeId, nascimento, sugestao, partoId) {
        const dialog = $id("adicionarModal");
        dialog.querySelector("form").reset();
        prepararFicha(dialog, {
            partoId, maeId, nascimento, procedencia: "nascido", precisaoNascimento: "conhecido", filiacaoMae: "informada"
        }, sugestao);
        dialog.showModal();
    }

    const motivos = { venda: "Venda", morte: "Morte", outra: "Outra saída" };
    const procedencias = { nascido: "Nascido na propriedade", adquirido: "Adquirido" };

    function dataExibida(valor) {
        return valor?.split("-").reverse().join("/");
    }

    async function consultarFicha(animal) {
        const dialog = $id("consultaGenetica");
        const lista = dialog.querySelector("dl");
        lista.replaceChildren();
        function linha(rotulo, valor) {
            if (valor == null || valor === "") return;
            lista.append(elemento("dt", rotulo), elemento("dd", valor));
        }
        linha("Animal", nome(animal));
        linha("Cadastro", origem(animal));
        linha("Saída", motivos[animal.motivoSaida]);
        linha("Procedência", procedencias[animal.procedencia]);
        linha("Tipo", animal.tipo);
        linha("Sexo", animal.sexo);
        linha("Nascimento", [dataExibida(animal.nascimento), animal.precisaoNascimento].filter(Boolean).join(" · "));
        linha("Raça", racaExibida(animal));
        for (const [rotulo, id, classe] of [["Pai", animal.paiId, animal.filiacaoPai], ["Mãe", animal.maeId, animal.filiacaoMae]]) {
            const familiar = animais.get(id);
            linha(rotulo, familiar ? [nome(familiar), classe && "filiação " + classe].filter(Boolean).join(" · ") : "Sem informação");
        }
        if (animal.peso) linha("Último peso", relatorioDados.medida(animal.peso, "kg"));
        if (animal.desmama) linha("Desmama", relatorioDados.medida(animal.desmama.peso, "kg") + " em " + dataExibida(animal.desmama.data));
        if (animal.tipo === "Leiteira") linha("Acompanhar reprodução", animal.acompanhar_reproducao ? "Sim" : "Não");
        for (const chave of ["fazenda", "registro", "central", "observacao"]) linha(camposExternos[chave], animal[chave]);
        const destino = dialog.querySelector("div");
        destino.textContent = "Consultando composição…";
        dialog.showModal();
        const controle = new AbortController();
        dialog.onclose = () => controle.abort();
        try {
            const dados = await geneticaDados.composicao(animal.id, controle.signal);
            if (controle.signal.aborted) return;
            destino.replaceChildren();
            composicaoInterface.mostrar(destino, dados, dados.informada ? "Composição informada" : "Composição estimada");
            composicaoInterface.mostrarCoeficiente(destino, dados, "Consanguinidade");
        } catch (erro) {
            if (!controle.signal.aborted) destino.textContent = erro.message;
        }
    }

    function cartao(animal, titulo, foco = false) {
        const botao = animal && !foco;
        const item = elemento(botao ? "button" : "div", "", "genetica-cartao");
        item.append(elemento("small", titulo));
        if (!animal) {
            item.classList.add("desconhecido");
            item.append(elemento("span", "Sem informação"));
            return item;
        }
        item.append(elemento("strong", nome(animal)));
        const data = animal.nascimento && dataExibida(animal.nascimento) +
            (animal.precisaoNascimento === "estimado" ? " (estimado)" : "");
        const idade = !animal.origem && geneticaDados.idade(animal.nascimento, vacinacaoDados.hoje());
        const dados = [racaExibida(animal), animal.sexo, data, idade, origem(animal), motivos[animal.motivoSaida]].filter(Boolean);
        item.append(elemento("span", dados.join(" · ")));
        if (botao) {
            item.type = "button";
            item.onclick = () => {
                selecionado = animal.id;
                $id("buscaGenetica").value = "";
                filtrar();
                $id("animalGenetica").focus();
            };
        } else {
            item.classList.add("principal");
            const consultar = elemento("button", "Consultar ficha completa", "relatorio-link");
            consultar.type = "button";
            consultar.onclick = () => consultarFicha(animal);
            item.append(consultar);
            for (const chave of ["fazenda", "registro", "central", "observacao"]) {
                if (animal[chave]) item.append(elemento("span", camposExternos[chave] + " · " + animal[chave]));
            }
        }
        return item;
    }

    async function atualizarArvore(titulo) {
        const atualizou = await atualizarTabela().catch(() => false);
        if (atualizou) notificarTexto(titulo, "A árvore foi atualizada.", "sucesso");
        else notificarTexto(titulo, "Atualize a página para consultar a árvore.", "aviso");
    }

    function cartaoVinculo(animal, titulo, cria, campo) {
        const item = cartao(animal, titulo);
        if (!animal || !cria || cria.origem === "arquivado") return item;
        const familiar = animais.get(cria[campo]);
        if (!familiar) return item;
        const grupo = elemento("div", "", "genetica-vinculo");
        const papel = campo === "paiId" ? "pai" : "mãe";
        const descricao = `Desvincular ${nome(familiar)} como ${papel} de ${nome(cria)}?`;
        const acao = botaoHistorico("Desvincular", "link-slash", () => confirmarRemocao({
            titulo: "Desvincular " + papel,
            descricao: descricao + " As duas fichas serão mantidas." +
                (campo === "maeId" && cria.nascimento ? " Se houver um parto vinculado, a cria deixará de contar nele." : ""),
            desvincular: true,
            executar: () => geneticaDados.desvincular(cria, campo, familiar),
            atualizar: () => atualizarArvore("Filiação removida")
        }), true);
        acao.setAttribute("aria-label", descricao);
        grupo.append(item, acao);
        return grupo;
    }

    function renderizar() {
        const animal = animais.get(selecionado);
        $id("familiaGenetica").hidden = !animal;
        if (!animal) return;
        composicaoInterface.consultar(animal.id);
        const geracoes = $id("geracoesGenetica");
        const expandido = geracoes.getAttribute("aria-expanded") === "true";
        geracoes.textContent = expandido ? "Ocultar avós" : "Mostrar avós";
        const arvore = $id("arvoreGenetica");
        const ramos = elemento("div", "", "genetica-ramos");
        const lados = [
            [animal.paiId, "Pai", "Avô paterno", "Avó paterna"],
            [animal.maeId, "Mãe", "Avô materno", "Avó materna"]
        ];
        for (const [id, pai, avô, avó] of lados) {
            const familiar = animais.get(id);
            const ramo = elemento("div", "", "genetica-ramo");
            if (expandido) {
                const avos = elemento("div", "", "genetica-avos");
                avos.append(cartaoVinculo(animais.get(familiar?.paiId), avô, familiar, "paiId"),
                    cartaoVinculo(animais.get(familiar?.maeId), avó, familiar, "maeId"));
                ramo.append(avos);
            }
            const classe = pai === "Pai" ? animal.filiacaoPai : animal.filiacaoMae;
            ramo.append(cartaoVinculo(familiar, classe ? pai + " · filiação " + classe : pai,
                animal, pai === "Pai" ? "paiId" : "maeId"));
            ramos.append(ramo);
        }
        arvore.replaceChildren(ramos, cartao(animal, "Animal selecionado", true));
        $id("excluirExterno").hidden = animal.origem !== "externo";
        $id("excluirExterno").onclick = () => confirmarRemocao({
            titulo: "Excluir familiar externo",
            descricao: `Excluir a ficha de ${nome(animal)}? Familiares com descendentes ou eventos vinculados são preservados.`,
            executar: () => geneticaDados.excluirExterno(animal),
            atualizar: () => atualizarArvore("Familiar excluído")
        });
        $id("editarGenetica").hidden = animal.origem === "arquivado";
        $id("editarGenetica").textContent = animal.origem === "externo" ? "Editar familiar externo" : "Editar genética";
        const lista = $id("descendentesGenetica");
        const descendentes = geneticaDados.descendentes(animal.id, animais.values());
        lista.replaceChildren();
        if (!descendentes.length) lista.append(elemento("p", "Nenhum descendente registrado."));
        descendentes.forEach((grupo, indice) => {
            const rotulo = ["Filhos", "Netos", "Bisnetos"][indice] || (indice + 1) + "ª geração";
            const linha = elemento("div", "", "genetica-crias");
            for (const cria of grupo) {
                const campo = cria.paiId === animal.id ? "paiId" : "maeId";
                linha.append(indice ? cartao(cria, rotulo) : cartaoVinculo(cria, rotulo, cria, campo));
            }
            lista.append(linha);
        });
    }

    function filtrar() {
        const busca = $id("buscaGenetica").value.trim().toLowerCase();
        const lista = [...animais.values()].filter(item => nome(item).toLowerCase().includes(busca));
        const select = $id("animalGenetica");
        opcoes(select, lista, selecionado);
        select.disabled = !lista.length;
        selecionado = select.value;
        $id("estadoGenetica").textContent = !animais.size ? "Cadastre um animal em Animais para começar."
            : !lista.length ? "Nenhum animal encontrado." : "Selecione um familiar para ver a árvore dele.";
        renderizar();
    }

    async function abrir({ manterBusca = false } = {}) {
        const pedido = Symbol();
        consulta = pedido;
        const estado = $id("estadoGenetica");
        cruzamentoInterface.limpar();
        if (!$id("desempenhoGenetica").hidden) descendentesInterface.carregar();
        estado.textContent = "Carregando genealogia…";
        $id("familiaGenetica").hidden = true;
        $id("buscaGenetica").disabled = $id("animalGenetica").disabled = true;
        try {
            const familiares = await geneticaDados.familiares();
            if (consulta !== pedido) return;
            animais = new Map([...bois, ...familiares].map(item => [item.id, item]));
            cruzamentoInterface.carregar([...animais.values()], opcoes);
            $id("buscaGenetica").disabled = false;
            if (!manterBusca) $id("buscaGenetica").value = "";
            filtrar();
        } catch (erro) {
            if (consulta !== pedido) return;
            estado.textContent = "Abra a aba novamente para tentar carregar a genealogia.";
            $id("orientacaoSimulador").textContent = estado.textContent;
            notificarTexto("Erro ao consultar genealogia", erro.message, "erro");
        }
    }

    function editar() {
        const animal = animais.get(selecionado);
        if (animal.origem === "externo") {
            const dialog = $id("externoGenetica");
            const form = dialog.querySelector("form");
            dialog.dataset.animalId = animal.id;
            prepararFicha(dialog, animal);
            composicaoInterface.preencher(form, "externo", animal.composicao, animal.raca);
            for (const chave of Object.keys(camposExternos)) form.elements[chave].value = animal[chave] || "";
            dialog.showModal();
        } else if (!animal.origem) {
            const dialog = $id("editarDadosGeneticos");
            dialog.dataset.animalId = animal.id;
            $id("identificacaoGenetica").textContent = nome(animal);
            prepararFicha(dialog, animal);
            dialog.showModal();
        }
    }

    document.addEventListener("DOMContentLoaded", () => {
        const botoes = document.querySelectorAll(".genetica-secoes button");
        for (const botao of botoes) {
            botao.onclick = () => {
                for (const item of botoes) {
                    item.setAttribute("aria-pressed", String(item === botao));
                    $id(item.getAttribute("aria-controls")).hidden = item !== botao;
                }
                if (!$id("desempenhoGenetica").hidden) descendentesInterface.carregar();
            };
        }
        const edicao = $id("editarDadosGeneticos");
        montarFicha(edicao);
        edicao.querySelector("form").onsubmit = evento => {
            evento.preventDefault();
            const form = evento.currentTarget;
            if (!validarFormulario(form)) return;
            const dados = lerFicha(form);
            if (!Object.keys(dados).length) {
                notificarTexto("Nenhuma alteração", "Os dados genéticos continuam iguais.", "aviso", edicao);
                return;
            }
            const id = edicao.dataset.animalId;
            dados.revisaoGenetica = Number(form.dataset.revisaoGenetica);
            enviarFichaAnimal(edicao, form.querySelector('button[type="submit"]'), () =>
                geneticaDados.atualizarGenetica(id, dados), {
                sucesso: "Genética atualizada", erro: "Erro ao atualizar genética",
                campos: { raca: "raçaGenetica" },
                descricao: () => nome(animais.get(id))
            });
        };
        montarFicha($id("editarModal"));
        montarFicha($id("adicionarModal"));
        $id("novoAnimal").addEventListener("click", () => {
            const dialog = $id("adicionarModal");
            dialog.querySelector("form").reset();
            prepararFicha(dialog);
        });
        $id("buscaGenetica").oninput = filtrar;
        $id("animalGenetica").onchange = evento => {
            selecionado = evento.target.value;
            renderizar();
        };
        $id("geracoesGenetica").onclick = evento => {
            const botao = evento.currentTarget;
            botao.setAttribute("aria-expanded", String(botao.getAttribute("aria-expanded") !== "true"));
            renderizar();
        };
        $id("editarGenetica").onclick = editar;
        const dialog = $id("externoGenetica");
        const form = dialog.querySelector("form");
        form.prepend(camposFamiliar("", "Dados conhecidos"));
        montarFicha(dialog);
        form.onsubmit = evento => {
            evento.preventDefault();
            if (!validarFormulario(form)) return;
            enviarFichaAnimal(dialog, form.querySelector('button[type="submit"]'), () =>
                geneticaDados.atualizarExterno(dialog.dataset.animalId, {
                    ...lerExterno(form, ""), ...lerGenealogia(form), revisaoGenetica: Number(form.dataset.revisaoGenetica)
                }), {
                sucesso: "Familiar atualizado", erro: "Erro ao atualizar familiar",
                descricao: () => "Os dados foram atualizados em todas as árvores."
            });
        };
    });

    return { abrir, prepararFicha, lerFicha, cadastrarCria };
})();
