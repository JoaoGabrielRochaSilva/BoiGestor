/* Editor reutilizado nas fichas de animais, familiares externos e na calculadora. */
const composicaoInterface = (() => {
    const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 });
    let consulta;

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    let catalogo;
    let carregando = false;

    async function carregarRacas() {
        if (catalogo || carregando || !obterTokenSessao()) return;
        carregando = true;
        try {
            catalogo = await geneticaDados.listarRacas();
            for (const editor of document.querySelectorAll(".composicao-editor")) editor.atualizarOpcoes();
        } catch (erro) {
            notificarTexto("Erro ao carregar raças", erro.message + " Selecione o campo para tentar novamente.", "erro",
                document.querySelector("dialog[open]"));
        } finally {
            carregando = false;
        }
    }

    document.addEventListener("DOMContentLoaded", carregarRacas);

    function criar(grupo, titulo, nomeCampo = "") {
        const ficha = Boolean(nomeCampo);
        const editor = elemento("fieldset", "", "composicao-editor");
        editor.dataset.grupo = grupo;
        const linhas = elemento("div", "");
        const adicionar = elemento("button", ficha ? "+ Outra raça" : "+ Adicionar raça");
        adicionar.type = "button";
        const ajuda = elemento("small", "");
        const legado = elemento("small", "");
        editor.append(elemento("legend", titulo), legado, linhas, adicionar, ajuda);

        function preencherOpcoes(select, atual) {
            const inicial = catalogo ? "Selecione a raça" : "Carregar raças…";
            select.replaceChildren(new Option(inicial, ""));
            if (grupo === "animal" && catalogo) {
                select.add(new Option("Não informada · estimar pelos pais", catalogo.naoInformada));
            }
            for (const nome of catalogo?.racas || []) select.add(new Option(nome, nome));
            // Valores antigos só aparecem na linha de origem.
            if (atual && ![...select.options].some(opcao => opcao.value === atual)) {
                select.add(new Option(atual + " (cadastro anterior)", atual));
            }
            select.value = atual;
        }

        function atualizar() {
            const varias = linhas.childElementCount > 1;
            const usadas = new Set([...linhas.querySelectorAll("select")].map(campo => campo.value));
            let total = 0;
            for (const [indice, linha] of [...linhas.children].entries()) {
                const [raca, percentual, remover] = linha.children;
                const principal = ficha && !indice;
                raca.name = principal ? nomeCampo : grupo + "Raca" + indice;
                if (principal && grupo === "animal") raca.id = nomeCampo;
                raca.required = !ficha || grupo === "animal" || varias;
                for (const opcao of raca.options) {
                    opcao.disabled = opcao.value === catalogo?.naoInformada ? varias :
                        Boolean(opcao.value && opcao.value !== raca.value && usadas.has(opcao.value));
                }
                const desconhecida = raca.value === catalogo?.naoInformada;
                const anterior = !varias && editor.dataset.composicao === "null" && raca.value === editor.dataset.raca;
                const foraDaLista = catalogo && raca.value && !desconhecida && !catalogo.racas.includes(raca.value);
                raca.setCustomValidity(varias && desconhecida ? "Selecione uma raça da lista." : "");
                percentual.name = grupo + "Percentual" + indice;
                percentual.disabled = !raca.value || desconhecida || Boolean(foraDaLista);
                if (!raca.value || desconhecida) percentual.value = "";
                if (foraDaLista) percentual.value = percentual.defaultValue;
                percentual.required = !percentual.disabled && !anterior;
                percentual.placeholder = "%";
                const invalido = percentual.validity.rangeUnderflow || percentual.validity.rangeOverflow ||
                    percentual.validity.stepMismatch || percentual.validity.badInput;
                percentual.setCustomValidity(percentual.validity.valueMissing ? "Informe o percentual da raça." :
                    invalido ? "Informe um percentual maior que zero e até 100%, com no máximo quatro casas decimais." : "");
                remover.hidden = ficha && !varias;
                total += Math.round((percentual.valueAsNumber || 0) * 10000);
            }
            const excedeu = total > 1000000;
            if (excedeu) linhas.lastElementChild.querySelector("input").setCustomValidity("A soma não pode passar de 100%.");
            adicionar.disabled = linhas.childElementCount >= Math.min(32, catalogo?.racas.length ?? 32);
            const atual = linhas.querySelector("select")?.value;
            if (total || varias) {
                ajuda.textContent = "Total informado · " + formato.format(total / 10000) + "%." +
                    (excedeu ? " A soma não pode passar de 100%." : "") +
                    (grupo === "animal" ? " Os percentuais substituem a estimativa dos pais." : "");
            } else if (atual && atual === catalogo?.naoInformada) {
                ajuda.textContent = "A composição será estimada pelos pais conhecidos.";
            } else if (atual && atual === editor.dataset.raca && editor.dataset.composicao === "null") {
                ajuda.textContent = "Cadastro anterior sem percentual. Você pode manter a identificação atual.";
            } else {
                ajuda.textContent = "Informe o percentual de cada raça. A parcela que faltar para 100% fica desconhecida.";
            }
        }

        editor.atualizarOpcoes = () => {
            for (const campo of linhas.querySelectorAll("select")) preencherOpcoes(campo, campo.value);
            atualizar();
        };

        function incluir(item = {}) {
            const linha = elemento("div", "", "composicao-linha");
            const raca = document.createElement("select");
            raca.setAttribute("aria-label", "Raça");
            raca.onfocus = carregarRacas;
            preencherOpcoes(raca, item.raca || "");
            const percentual = document.createElement("input");
            percentual.type = "number";
            percentual.setAttribute("aria-label", "Percentual da raça");
            percentual.min = percentual.step = "0.0001";
            percentual.max = "100";
            percentual.defaultValue = item.percentual ?? "";
            const remover = elemento("button", "×");
            remover.type = "button";
            remover.setAttribute("aria-label", "Remover raça");
            remover.onclick = () => {
                linha.remove();
                editor.dispatchEvent(new Event("input", { bubbles: true }));
            };
            linha.append(raca, percentual, remover);
            linhas.append(linha);
            return raca;
        }

        editor.addEventListener("input", atualizar);
        adicionar.onclick = () => {
            incluir().focus();
            editor.dispatchEvent(new Event("input", { bubbles: true }));
        };
        editor.preencher = (itens, raca) => {
            linhas.replaceChildren();
            for (const item of itens || []) incluir(item);
            if (ficha && !itens?.length) incluir({ raca });
            editor.dataset.raca = raca || "";
            editor.dataset.composicao = JSON.stringify(itens || null);
            const rotulo = itens?.map(item => item.raca).join(" × ");
            legado.textContent = rotulo && raca && rotulo !== raca
                ? "Identificação atual · " + raca + ". Ao alterar as raças, o nome será atualizado." : "";
            legado.hidden = !legado.textContent;
            atualizar();
        };
        editor.preencher();
        return editor;
    }

    function editor(form, grupo) {
        return form.querySelector('.composicao-editor[data-grupo="' + grupo + '"]');
    }

    function preencher(form, grupo, itens, raca) {
        editor(form, grupo).preencher(itens, raca);
    }

    function ler(form, grupo) {
        const linhas = editor(form, grupo).querySelectorAll(".composicao-linha");
        if (!linhas.length || (linhas.length === 1 && !linhas[0].children[1].value)) return null;
        return [...linhas].map(linha => {
            const [raca, percentual] = linha.children;
            return { raca: raca.value.trim(), percentual: percentual.valueAsNumber };
        });
    }

    function lerFicha(form, grupo) {
        const painel = editor(form, grupo);
        const composicao = ler(form, grupo);
        const original = JSON.parse(painel.dataset.composicao);
        const simples = painel.querySelector("select").value;
        const nomes = composicao?.map(item => item.raca).join(" × ") || simples;
        const anteriores = original?.map(item => item.raca).join(" × ") || painel.dataset.raca;
        // Preserva nomes comerciais de cruzamentos já cadastrados e o texto de fichas antigas.
        const manterRotulo = nomes === anteriores && Boolean(composicao) === Boolean(original);
        const raca = manterRotulo ? painel.dataset.raca : nomes;
        return { raca, composicao, mudou: raca !== painel.dataset.raca ||
            JSON.stringify(composicao) !== painel.dataset.composicao };
    }

    function mostrar(destino, dados, titulo = "Composição racial esperada da cria", { explicar = true } = {}) {
        const painel = elemento("div", "", "composicao-resumo");
        painel.append(elemento("h3", titulo));
        const itens = [...dados.racas];
        if (dados.desconhecido > 1e-9) itens.push({ raca: "Desconhecida", percentual: dados.desconhecido, incerta: true });
        for (const item of itens) {
            const linha = elemento("div", "", "composicao-barra");
            const barra = document.createElement("progress");
            barra.max = 100;
            barra.value = item.percentual;
            barra.setAttribute("aria-label", item.raca);
            if (item.incerta) barra.classList.add("incerta");
            const valor = item.percentual < 0.0001 ? "< 0,0001" : formato.format(item.percentual);
            linha.append(elemento("span", item.raca), barra, elemento("strong", valor + "%"));
            painel.append(linha);
        }
        if (explicar && !dados.informada) {
            painel.append(elemento("p", dados.racas.length
                ? "Estimativa pelo pedigree. Cada um dos pais contribui com metade da composição esperada."
                : "Informe os percentuais na ficha do animal ou dos antepassados para calcular a composição."));
        }
        destino.append(painel);
    }

    function mostrarCoeficiente(destino, dados, titulo) {
        const painel = elemento("div", "", "coeficiente-genetica");
        const percentual = dados.coeficiente * 100;
        const valor = percentual > 0 && percentual < 0.0001 ? "< 0,0001" : formato.format(percentual);
        painel.append(elemento("strong", titulo + " · " + (dados.coeficiente == null ? "Dados insuficientes" : valor + "%")));
        painel.append(elemento("p", dados.coeficiente == null
            ? "Complete os vínculos de pai, mãe e antepassados para avaliar a consanguinidade."
            : "Estimativa pelo pedigree, considerando fundadores não aparentados. " +
                (dados.incompleto ? "Há lacunas na árvore e o valor pode estar subestimado." : "Vínculos desconhecidos podem alterar o resultado.")));
        destino.append(painel);
    }

    async function consultar(id) {
        consulta?.abort();
        const destino = document.getElementById("composicaoAnimal");
        const controle = new AbortController();
        consulta = controle;
        const imprimir = document.getElementById("pdfGenealogia");
        imprimir.disabled = true;
        destino.textContent = "Consultando composição…";
        try {
            const dados = await geneticaDados.composicao(id, controle.signal);
            if (controle.signal.aborted) return;
            destino.replaceChildren();
            mostrar(destino, dados, dados.informada ? "Composição racial informada" : "Composição racial estimada");
            mostrarCoeficiente(destino, dados, "Coeficiente de consanguinidade (F)");
            imprimir.disabled = false;
        } catch (erro) {
            if (!controle.signal.aborted) destino.textContent = erro.message;
        }
    }

    return { criar, preencher, ler, lerFicha, mostrar, mostrarCoeficiente, consultar };
})();
