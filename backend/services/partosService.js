const { ObjectId } = require("mongodb");
const lactacaoDAO = require("../models/lactacaoDAO");
const matrizDAO = require("../models/matrizDAO");
const boiDAO = require("../models/boiDAO");
const geneticaDAO = require("../models/geneticaDAO");
const { erroPartos } = require("./integridadeAnimal");

// Mesma regra da sugestão de pai. Uma cobertura sem identificação também gera ambiguidade.
function paiDoCiclo(eventos, data) {
    const candidatos = [];
    for (const evento of eventos) {
        if (evento.data >= data) break;
        if (evento.tipo === "parto" || evento.resultado === "negativa") candidatos.length = 0;
        if (evento.tipo === "cobertura") candidatos.push(evento.reprodutor_id);
    }
    return candidatos.length === 1 ? candidatos[0]?.toString() : null;
}

function conflito(mensagem, campo) {
    return { status: 409, mensagem, campo };
}

async function nascimentos(maeId, usuarioId, session) {
    const ativas = await boiDAO.nascimentosPorMae(maeId, usuarioId, session);
    const arquivadas = await geneticaDAO.nascimentosPorMae(maeId, usuarioId, session);
    return ativas.concat(arquivadas);
}

// A chave histórica de um parto é o par mãe e dia de nascimento. Não altere fichas
// de descendentes silenciosamente, inclusive quando já saíram do rebanho.
function validarEventos(antes, depois, crias) {
    const partos = depois.filter(item => item.tipo === "parto");
    const anteriores = antes.filter(item => item.tipo === "parto");
    for (const parto of anteriores) {
        if (!crias.some(cria => cria.nascimento === parto.data)) continue;
        if (!partos.some(item => item._id.equals(parto._id) && item.data === parto.data)) {
            return conflito("Este parto tem crias vinculadas. Confira as filiações em Genética antes de trocar a matriz, a data, o tipo ou excluir o parto.");
        }
    }
    for (const parto of partos) {
        const vinculadas = crias.filter(item => item.nascimento === parto.data);
        if (!vinculadas.length) continue;
        const anterior = anteriores.find(item => item.data === parto.data);
        if (anterior?.crias != null && parto.crias == null) {
            return conflito("Mantenha a quantidade de crias enquanto houver fichas vinculadas ao parto.", "crias");
        }
        if (parto.crias != null && parto.crias < vinculadas.length && anterior?.crias !== parto.crias) {
            return conflito("A quantidade de crias é menor que a de fichas vinculadas ao parto.", "crias");
        }
        const pai = paiDoCiclo(depois, parto.data);
        if (pai && (!anterior || pai !== paiDoCiclo(antes, parto.data)) &&
            vinculadas.some(cria => cria.paiId && cria.paiId !== pai)) {
            return conflito("O reprodutor do ciclo diverge da filiação de uma cria. Confira a árvore em Genética.");
        }
    }
}

// Também protege a inclusão direta em Animais e a edição posterior da genealogia.
async function validarCria(animal, original, usuarioId, session, { partoId, desvincularMae } = {}) {
    const { maeId, nascimento, paiId } = animal;
    const mesmaOrigem = original?.maeId === maeId && original?.nascimento === nascimento;
    if (!mesmaOrigem && !desvincularMae && original?.maeId && original.nascimento &&
        await matrizDAO.buscarParto(usuarioId, new ObjectId(original.maeId), original.nascimento, session)) {
        return conflito("Esta cria está vinculada a um parto. Em Genética, desvincule a mãe antes de corrigir a filiação ou o nascimento.");
    }
    let eventos;
    if (maeId && (!mesmaOrigem || original?.filiacaoMae !== animal.filiacaoMae)) {
        const id = new ObjectId(maeId);
        const [ficha] = await lactacaoDAO.listar(usuarioId, [id], session);
        // Considere também os partos posteriores ao nascimento que está sendo lançado.
        eventos = await matrizDAO.listar(usuarioId, [id], null, session);
        const datas = eventos.filter(e => e.tipo === "parto").map(e => e.data);
        if (ficha?.inicial?.situacao === "novilha" && !datas.some(data => !nascimento || data <= nascimento)) {
            return conflito("A mãe consta como novilha. Registre o parto em Matrizes ou corrija a situação inicial em Leite.", "maeId");
        }
        if (nascimento) {
            if (ficha?.inicial?.inicio) datas.push(ficha.inicial.inicio);
            const problema = erroPartos(null, datas, [animal]);
            if (problema) return conflito(problema, "nascimento");
        }
    }
    if (!maeId || !nascimento) {
        if (partoId) return conflito("Confira a matriz e a data do parto antes de cadastrar a cria.");
        return;
    }
    if (mesmaOrigem && original.paiId === paiId) return;
    eventos ??= await matrizDAO.listar(usuarioId, [new ObjectId(maeId)], nascimento, session);
    const parto = eventos.find(item => item.tipo === "parto" && item.data === nascimento);
    if (partoId && parto?._id.toString() !== partoId) {
        return conflito("O parto ou os dados da cria mudaram. Reabra o parto para continuar.");
    }
    if (!parto) return;
    if (!mesmaOrigem && parto.crias != null) {
        const crias = await nascimentos(maeId, usuarioId, session);
        if (crias.filter(item => item.nascimento === nascimento).length >= parto.crias) {
            return conflito("Todas as crias deste parto já estão cadastradas. Confira a quantidade na linha do tempo da matriz.");
        }
    }
    const pai = paiDoCiclo(eventos, nascimento);
    if (pai && paiId && pai !== paiId) {
        return conflito("O pai informado diverge da única cobertura do ciclo. Confira o evento da matriz.", "paiId");
    }
}

module.exports = { nascimentos, validarEventos, validarCria };
