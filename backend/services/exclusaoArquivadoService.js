const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { pesoDaPesagem } = require("../utils/pesagens");
const usuarioDAO = require("../models/usuarioDAO");
const geneticaDAO = require("../models/geneticaDAO");
const exclusaoDAO = require("../models/exclusaoArquivadoDAO");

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

module.exports = { impacto, excluir };
