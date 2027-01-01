const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { pesoDaPesagem } = require("../utils/pesagens");
const usuarioDAO = require("../models/usuarioDAO");
const geneticaDAO = require("../models/geneticaDAO");
const exclusaoDAO = require("../models/exclusaoArquivadoDAO");
const { validarReferencias } = require("./arquivadosService");

function temManejo(registro) {
    return Boolean(registro?.producao || registro?.alimentacao);
}

function avaliar(arquivo, vinculos) {
    const bloqueios = [];
    if (arquivo.versaoArquivo != null && arquivo.versaoArquivo !== 1) {
        bloqueios.push("Versão de arquivo não reconhecida.");
    }
    if (vinculos.ativos) bloqueios.push("Há uma ficha ativa com o mesmo identificador interno.");
    if (vinculos.filhosAtivos || vinculos.filhosFamiliares) {
        bloqueios.push("Há descendentes vinculados na genealogia, inclusive em fichas externas ou arquivadas.");
    }
    if (vinculos.eventos) bloqueios.push("O animal participa de eventos reprodutivos.");
    if (vinculos.partos) bloqueios.push("A cria está vinculada ao parto ou à lactação da mãe.");
    if (vinculos.lactacoes) bloqueios.push("Há histórico de lactação.");
    const manejo = vinculos.historico.some(item =>
        temManejo(item) || temManejo(item.dados_antigos) || temManejo(item.dados_novos));
    if (vinculos.registros || manejo || temManejo(arquivo.dadosRestauracao) || temManejo(arquivo)) {
        bloqueios.push("Há registros de produção ou alimentação individual.");
    }
    if (vinculos.semDono) bloqueios.push("Há registros antigos sem identificação da conta. Revise a titularidade.");
    if (vinculos.doses !== vinculos.canceladas) {
        bloqueios.push("Há doses aplicadas ou sem cancelamento confirmado.");
    }
    const quantidades = {
        historico: vinculos.historico.length,
        pesagens: vinculos.historico.filter(item => pesoDaPesagem(item) !== null).length,
        canceladas: vinculos.canceladas,
        lotes: vinculos.lotes
    };
    return { id: String(arquivo._id), revisaoArquivo: arquivo.revisaoArquivo ?? 0, bloqueios, quantidades };
}

async function impacto(usuarioId, id, session) {
    if (!ObjectId.isValid(id)) throw new ErroAplicacao(400, "ID do animal inválido.");
    const arquivo = await geneticaDAO.buscarArquivoCompleto(new ObjectId(id), usuarioId, session);
    if (!arquivo) throw new ErroAplicacao(404, "Animal arquivado não encontrado.");
    const vinculos = await exclusaoDAO.consultarVinculos(arquivo, usuarioId, session);
    return avaliar(arquivo, vinculos);
}

function conflito() {
    return new ErroAplicacao(409, "Os dados mudaram. Confira o impacto da exclusão novamente.");
}

function excluir(usuarioId, id, dados) {
    if (!ObjectId.isValid(id) || dados?.id !== id || dados.confirmar !== true ||
        !Number.isSafeInteger(dados.revisaoArquivo) || dados.revisaoArquivo < 0 || !dados.quantidades) {
        throw new ErroAplicacao(400, "Confira o animal e confirme a exclusão permanente.");
    }
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) throw new ErroAplicacao(401, "Entre novamente na sua conta.");
        const atual = await impacto(usuarioId, id, session);
        if (atual.bloqueios.length) throw new ErroAplicacao(409, atual.bloqueios.join(" "));
        if (atual.revisaoArquivo !== dados.revisaoArquivo ||
            Object.entries(atual.quantidades).some(([campo, total]) => dados.quantidades[campo] !== total)) {
            throw conflito();
        }

        const _id = new ObjectId(id);
        const removidos = await exclusaoDAO.removerRegistros(_id, usuarioId, session);
        if (Object.entries(removidos).some(([campo, total]) => atual.quantidades[campo] !== total)) throw conflito();
        const resultado = await geneticaDAO.retirarArquivo(_id, usuarioId, atual.revisaoArquivo, session);
        if (!resultado.deletedCount) throw conflito();
        return { success: true, id };
    });
}

function lerPrevia(valor) {
    if (typeof valor !== "string" || !ObjectId.isValid(valor)) {
        throw new ErroAplicacao(400, "Identificação da prévia inválida.");
    }
    return new ObjectId(valor);
}

function previaIndisponivel() {
    return new ErroAplicacao(409, "A prévia expirou, mudou ou já foi usada. Confira a lista e faça uma nova análise.");
}

async function impactoLote(usuarioId, dados) {
    const { animais, previaId, final } = dados ?? {};
    validarReferencias(animais);
    if (typeof final !== "boolean") throw new ErroAplicacao(400, "Informe se este é o último grupo.");
    const anterior = previaId === undefined ? null : lerPrevia(previaId);
    const resultados = [];
    // Limita as leituras simultâneas e conserva a ordem exibida na tabela.
    async function analisarItem(item) {
        try {
            const atual = await impacto(usuarioId, item.id);
            if (atual.revisaoArquivo !== item.revisaoArquivo) throw conflito();
            return atual;
        } catch (erro) {
            if (!(erro instanceof ErroAplicacao)) throw erro;
            return { id: item.id, bloqueios: [erro.message] };
        }
    }
    for (let i = 0; i < animais.length; i += 4) {
        resultados.push(...await Promise.all(animais.slice(i, i + 4).map(analisarItem)));
    }
    const ids = animais.map(item => item.id.toLowerCase());
    const elegiveis = resultados.filter(item => !item.bloqueios.length)
        .map(({ id, revisaoArquivo, quantidades }) => ({ id, revisaoArquivo, quantidades }));
    const salva = await exclusaoDAO.salvarGrupo(usuarioId, anterior, ids, elegiveis, final);
    if (!salva) throw previaIndisponivel();
    return { previaId: String(salva), resultados };
}

async function excluirLote(usuarioId, dados) {
    const { previaId, total, inicio, confirmacao, ids } = dados ?? {};
    const id = lerPrevia(previaId);
    if (!Number.isSafeInteger(total) || total < 1 || total > 2147483647 || !Number.isSafeInteger(inicio) ||
        inicio < 0 || inicio >= total || confirmacao !== `EXCLUIR ${total} ${total === 1 ? "ANIMAL" : "ANIMAIS"}`) {
        throw new ErroAplicacao(400, "Confira a quantidade e digite a confirmação de exclusão.");
    }
    const tamanho = Math.min(50, total - inicio);
    if (!Array.isArray(ids) || ids.length !== tamanho ||
        ids.some(valor => typeof valor !== "string" || !ObjectId.isValid(valor))) {
        throw new ErroAplicacao(400, "Confira os animais selecionados.");
    }
    const previa = await exclusaoDAO.reservarGrupo(usuarioId, id, total, inicio, ids);
    if (!previa) throw previaIndisponivel();

    const resultados = [];
    for (const item of previa.elegiveis) {
        try {
            // Revalide vínculos, revisão e contagens dentro da transação de cada animal.
            resultados.push(await excluir(usuarioId, item.id, { ...item, confirmar: true }));
        } catch (erro) {
            if (!(erro instanceof ErroAplicacao) || erro.status === 401) throw erro;
            resultados.push({ id: item.id, success: false, erro: erro.message });
        }
    }
    return resultados;
}

module.exports = { impacto, excluir, impactoLote, excluirLote };
