/* Comparações descritivas e impressão das consultas de genética. */
const descendentesInterface = (() => {
    const $id = id => document.getElementById(id);
    const formato = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 3 });
    const numero = valor => Number.isFinite(valor) ? formato.format(valor) : "—";
    const data = valor => valor ? valor.split("-").reverse().join("/") : "—";
    let consulta;
    let resultado;

    function elemento(tag, texto, classe) {
        const item = document.createElement(tag);
        item.textContent = texto;
        if (classe) item.className = classe;
        return item;
    }

    function nome(item) {
        const identificacao = [item.nome, item.ID != null && item.ID !== "" ? "#" + item.ID : ""].filter(Boolean);
        if (!identificacao.length) identificacao.push("Familiar " + item.id.slice(-6));
        if (item.origem === "arquivado") identificacao.push("Arquivado");
        if (item.origem === "externo") identificacao.push("Externo");
        return identificacao.join(" · ");
    }

    function tabela(destino, colunas, linhas, descricao) {
        const caixa = elemento("div", "", "descendentes-tabela");
        caixa.tabIndex = 0;
        const tabela = document.createElement("table");
        tabela.setAttribute("aria-label", descricao);
        const cabecalho = tabela.createTHead().insertRow();
        for (const texto of colunas) {
            const coluna = elemento("th", texto);
            coluna.scope = "col";
            cabecalho.append(coluna);
        }
        const corpo = tabela.createTBody();
        for (const valores of linhas) {
            const linha = corpo.insertRow();
            for (const valor of valores) linha.insertCell().append(valor);
        }
        caixa.append(tabela);
        destino.replaceChildren(caixa);
    }

    function media(dado, estimados = 0) {
        const valor = elemento("span", numero(dado.valor));
        if (dado.amostra) {
            let texto = dado.amostra === 1 ? "1 cria" : dado.amostra + " crias";
            if (estimados) texto += " · " + estimados + " por interpolação";
            valor.append(elemento("small", texto));
        }
        return valor;
    }

    function detalhar(item) {
        const painel = $id("detalheDescendentes");
        painel.hidden = false;
        const fechar = elemento("button", "Fechar detalhes", "descendentes-link");
        fechar.type = "button";
        fechar.onclick = () => { painel.hidden = true; };
        const titulo = elemento("h4", "Crias de " + nome(item));
        const conteudo = document.createElement("div");
        painel.replaceChildren(titulo, fechar, conteudo);
        const linhas = item.crias.map(cria => [
            nome(cria), cria.sexo || "—", data(cria.nascimento) + (cria.precisaoNascimento === "estimado" ? " (estimado)" : ""),
            numero(cria.pesoInicial), cria.desmama ? numero(cria.desmama.peso) + " em " + data(cria.desmama.data) : "—",
            numero(cria.peso205) + (cria.interpolado ? " (estimado)" : ""), numero(cria.gmd),
            cria.primeira ? data(cria.primeira) + " a " + data(cria.ultima) : "—"
        ]);
        tabela(conteudo, ["Animal", "Sexo", "Nascimento", "Ao nascer (kg)", "Desmama (kg)", "205 dias (kg)", "GMD (kg/dia)",
            "Pesagens"], linhas, titulo.textContent);
        painel.scrollIntoView({ block: "nearest" });
    }

    function comparar() {
        const grupo = $id("filtroDescendentes").elements.grupo.value;
        const matrizes = grupo === "matrizes";
        const titulo = (matrizes ? "Matrizes" : "Reprodutores") + " · " + (resultado.ano || "Todos os anos");
        $id("tituloComparativo").textContent = titulo;
        $id("detalheDescendentes").hidden = true;
        const destino = $id("comparativoGenetica");
        const itens = resultado[grupo];
        if (!itens.length) {
            destino.textContent = "Nenhum animal para comparar. Confira os vínculos e o período.";
            return;
        }
        const colunas = [matrizes ? "Matriz" : "Reprodutor", "Crias", "Ao nascer (kg)", "Desmama (kg)", "205 dias (kg)", "GMD (kg/dia)"];
        if (matrizes) colunas.push("Partos", "Último parto", "Intervalo médio (dias)");
        const linhas = itens.map(item => {
            const rotulo = elemento(item.crias.length ? "button" : "span", nome(item), "descendentes-link");
            if (item.crias.length) {
                rotulo.type = "button";
                rotulo.onclick = () => detalhar(item);
            }
            const crias = elemento("span", item.crias.length);
            const semSexo = item.crias.length - item.machos - item.femeas;
            crias.append(elemento("small", item.machos + " M · " + item.femeas + " F" +
                (semSexo ? " · " + semSexo + " sem sexo informado" : "")));
            const linha = [rotulo, crias, media(item.pesoInicial), media(item.pesoDesmama),
                media(item.peso205, item.interpolados), media(item.gmd)];
            if (matrizes) linha.push(item.partos, data(item.ultimoParto), numero(item.intervalo.valor));
            return linha;
        });
        tabela(destino, colunas, linhas, titulo);
        destino.append(elemento("p", "Crias vinculadas à árvore, incluindo arquivadas. M = machos e F = fêmeas." +
            (matrizes ? " Partos e intervalos usam os eventos registrados no período, independentemente das crias vinculadas." : "")));
    }

    function evolucao({ serie, semData }) {
        const destino = $id("evolucaoGenetica");
        const ausentes = semData === 1 ? "1 animal sem data ficou fora da série."
            : semData + " animais sem data ficaram fora da série.";
        $id("notaEvolucao").textContent = "A série inclui todos os anos, independentemente do filtro. " +
            "Cada animal ativo ou arquivado contribui igualmente para a média do ano em que nasceu. " +
            (semData ? ausentes : "");
        destino.replaceChildren();
        if (!serie.length) {
            destino.textContent = "Informe datas de nascimento nas fichas para acompanhar a evolução.";
            return;
        }
        for (const grupo of serie) {
            const titulo = grupo.ano + " · " + grupo.quantidade + (grupo.quantidade === 1 ? " animal" : " animais");
            composicaoInterface.mostrar(destino, grupo, titulo, { explicar: false });
        }
    }

    async function carregar() {
        const form = $id("filtroDescendentes");
        const campo = form.elements.ano;
        campo.max = vacinacaoDados.hoje().slice(0, 4);
        if (!validarFormulario(form)) return;
        consulta?.abort();
        const controle = new AbortController();
        consulta = controle;
        const restaurar = iniciarAcaoBotao(form.querySelector('[type="submit"]'), "Aplicando…", controle.signal);
        const ano = campo.value ? String(campo.valueAsNumber).padStart(4, "0") : "";
        const estado = $id("estadoDescendentes");
        estado.textContent = "Consultando pesagens, partos e genealogia…";
        $id("relatorioDescendentes").hidden = true;
        $id("pdfDesempenho").disabled = true;
        try {
            const dados = await geneticaDados.desempenho(ano, controle.signal);
            if (controle.signal.aborted) return;
            resultado = dados;
            comparar();
            evolucao(resultado.evolucao);
            estado.textContent = "Selecione o nome de um animal para consultar suas crias.";
            $id("relatorioDescendentes").hidden = false;
            $id("pdfDesempenho").disabled = false;
        } catch (erro) {
            if (controle.signal.aborted) return;
            estado.textContent = "Use Aplicar para tentar novamente.";
            notificarErroFormulario(form, "Erro ao carregar desempenho", erro);
        } finally {
            restaurar();
        }
    }

    function imprimir() {
        const descricao = $id("genealogia").hidden ? "Desempenho dos descendentes" : "Relatório genealógico";
        $id("cabecalhoGeneticaPDF").textContent = "Boi Gestor · " + descricao + " · " + data(vacinacaoDados.hoje());
        document.body.classList.add("imprimindo-genetica");
        window.print();
    }

    document.addEventListener("DOMContentLoaded", () => {
        const form = $id("filtroDescendentes");
        form.onsubmit = evento => {
            evento.preventDefault();
            carregar();
        };
        form.elements.grupo.onchange = () => {
            if (resultado) comparar();
        };
        $id("pdfGenealogia").onclick = imprimir;
        $id("pdfDesempenho").onclick = imprimir;
        window.addEventListener("afterprint", () => document.body.classList.remove("imprimindo-genetica"));
    });

    return { carregar };
})();
