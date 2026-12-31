const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const { erroPartos } = require("./integridadeAnimal");
const partosService = require("./partosService");
const usuarioDAO = require("../models/usuarioDAO");
const boiDAO = require("../models/boiDAO");
const lactacaoDAO = require("../models/lactacaoDAO");
const matrizDAO = require("../models/matrizDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { finalidadeAnimal } = require("../utils/tipoAnimal");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { dataAteHoje } = require("./validacaoGenealogia");
const { DIA_MS, dataCivil } = require("./relatorioService");

function validarInicial(dados, animal, fuso) {
    if (dados == null) return null;
    const { situacao, inicio = null, secagem = null } = dados;
    if (finalidadeAnimal(animal) !== "leite" || !["novilha", "lactacao", "seca"].includes(situacao)) {
        throw new ErroAplicacao(400, "Confira a situação produtiva da leiteira.", "situacaoInicial");
    }
    if (situacao === "novilha" ? inicio !== null : !dataAteHoje(inicio, fuso) || (animal.nascimento && inicio <= animal.nascimento)) {
        throw new ErroAplicacao(400, "Informe um parto após o nascimento e até hoje.", "inicio");
    }
    if (situacao === "seca" ? !dataAteHoje(secagem, fuso) || secagem <= inicio : secagem !== null) {
        throw new ErroAplicacao(400, "Informe uma secagem após o parto e até hoje.", "secagem");
    }
    const problema = inicio && erroPartos(animal.nascimento, [inicio]);
    if (problema) throw new ErroAplicacao(400, problema, "inicio");
    return { situacao, inicio, secagem };
}

// A secagem é o primeiro dia seco. Um novo parto limita o ciclo anterior mesmo sem secagem conhecida.
function ciclosDe(eventos, { inicial, secagens = [] } = {}) {
    const ciclos = eventos.filter(e => e.tipo === "parto").map(e => ({
        inicio: e.data, partoId: String(e._id), secagem: secagens.find(s => s.partoId === String(e._id))?.data ?? null
    }));
    if (inicial?.inicio) ciclos.unshift({ inicio: inicial.inicio, secagem: inicial.secagem, partoId: null });
    return ciclos;
}

function cicloEm(ciclos, data) {
    return ciclos.findLast(item => item.inicio <= data);
}

function situacaoEm(ciclos, inicial, data) {
    const ciclo = cicloEm(ciclos, data);
    if (!ciclo) return inicial?.situacao === "novilha" ? "novilha" : "desconhecida";
    return ciclo.secagem && ciclo.secagem <= data ? "seca" : "lactacao";
}

function resumo(eventos, ficha, fim, partoPrevisto, medicoes) {
    const ciclos = ciclosDe(eventos, ficha).filter(ciclo => ciclo.inicio <= fim);
    const situacao = situacaoEm(ciclos, ficha?.inicial, fim);
    const ativa = situacao === "lactacao";
    const dias = ativa ? (dataCivil(fim) - dataCivil(ciclos.at(-1).inicio)) / DIA_MS + 1 : null;
    const previsao = ativa && partoPrevisto
        ? new Date(+dataCivil(partoPrevisto) - 60 * DIA_MS).toISOString().slice(0, 10) : null;
    const dados = { situacao, dias, previsao };
    if (medicoes) {
        const pendentes = medicoes.filter(m => m.data <= fim && situacaoEm(ciclos, ficha?.inicial, m.data) !== "lactacao");
        dados.semCiclo = { quantidade: pendentes.length, litros: pendentes.reduce((soma, m) => soma + m.valor, 0) };
        dados.revisao = ficha?.revisao ?? 0;
        const inicial = ficha?.inicial;
        dados.inicial = inicial?.situacao === "novilha" ? inicial : null;
        if (inicial?.inicio && inicial.inicio <= fim) {
            const seca = inicial.secagem && inicial.secagem <= fim;
            dados.inicial = { situacao: seca ? "seca" : "lactacao", inicio: inicial.inicio, secagem: seca ? inicial.secagem : null };
        }
        dados.ciclos = ciclos.map((ciclo, i) => {
            const limite = ciclo.secagem ?? ciclos[i + 1]?.inicio;
            const medidas = medicoes.filter(item => item.data >= ciclo.inicio && item.data <= fim && (!limite || item.data < limite));
            return {
                ...ciclo, secagem: ciclo.secagem <= fim ? ciclo.secagem : null,
                encerrado: Boolean(limite && limite <= fim),
                litros: medidas.length ? medidas.reduce((total, item) => total + item.valor, 0) : null
            };
        });
    }
    return dados;
}

function indicadores(linhas, fim) {
    const totais = { total: linhas.length, lactacao: 0, seca: 0, novilha: 0, desconhecida: 0 };
    const agenda = [];
    const limite = +dataCivil(fim) + 30 * DIA_MS;
    let soma = 0;
    let medidas = 0;
    for (const { id, lactacao, indicador } of linhas) {
        totais[lactacao.situacao]++;
        if (lactacao.situacao === "lactacao" && indicador !== null) {
            soma += indicador;
            medidas++;
        }
        if (lactacao.previsao && +dataCivil(lactacao.previsao) <= limite) {
            agenda.push({ id, previsao: lactacao.previsao });
        }
    }
    agenda.sort((a, b) => a.previsao.localeCompare(b.previsao));
    return { totais, media: medidas ? soma / medidas : null, agenda };
}

async function carregar(usuarioId, animais) {
    if (!animais.length) return new Map();
    const fichas = await lactacaoDAO.listar(usuarioId, animais.map(a => new ObjectId(a.id)));
    return new Map(fichas.map(item => [String(item.animal_id), item]));
}

async function validarMedicao(usuarioId, animal, data, session) {
    if (animal.nascimento && data <= animal.nascimento) {
        throw new ErroAplicacao(400, "A produção deve ser posterior ao nascimento.", "data");
    }
    const [ficha] = await lactacaoDAO.listar(usuarioId, [animal._id], session);
    const eventos = await matrizDAO.listar(usuarioId, [animal._id], data, session);
    const ciclos = ciclosDe(eventos, ficha);
    if (situacaoEm(ciclos, ficha?.inicial, data) !== "lactacao") {
        throw new ErroAplicacao(409, "Não há lactação nessa data. Confira o parto e a secagem na ficha de leite.", "data");
    }
}

async function conferir(usuarioId, animal, ficha, eventos, session, anteriores, crias) {
    const ciclos = ciclosDe(eventos, ficha);
    const problema = erroPartos(animal.nascimento, ciclos.map(c => c.inicio), crias);
    if (problema) throw new ErroAplicacao(409, problema, "data");
    if (ficha?.inicial?.situacao === "novilha") {
        if (crias.some(cria => !ciclos.length || (cria.nascimento && cria.nascimento < ciclos[0].inicio))) {
            throw new ErroAplicacao(409, "Há crias vinculadas antes do primeiro parto. Confira a situação inicial e a genealogia.");
        }
    }
    if (ficha?.secagens.some(s => !ciclos.some(c => c.partoId === s.partoId))) {
        throw new ErroAplicacao(409, "Remova a secagem vinculada antes de alterar o parto.");
    }
    for (const [i, ciclo] of ciclos.entries()) {
        const proximo = ciclos[i + 1]?.inicio;
        if ((proximo && (ciclo.inicio >= proximo || ciclo.secagem >= proximo)) || (ciclo.secagem && ciclo.secagem <= ciclo.inicio)) {
            throw new ErroAplicacao(409, "Confira a ordem dos partos e das secagens na ficha de leite.");
        }
    }
    const medidas = await relatorioDAO.listarLeite(usuarioId, String(animal._id), null, session);
    for (const { data } of medidas) {
        const anterior = cicloEm(anteriores, data);
        const atual = cicloEm(ciclos, data);
        if (!atual || (atual.secagem && data >= atual.secagem)) {
            throw new ErroAplicacao(409, "Há produção fora da lactação. Confira a situação inicial, as secagens e as medições.");
        }
        // Um ciclo manual tem partoId nulo. A promoção na mesma data já foi conciliada.
        if (anterior && anterior.partoId !== atual.partoId) {
            throw new ErroAplicacao(409, "A alteração transferiria leite para outra lactação. Confira os lançamentos de " +
                data.split("-").reverse().join("/") + " antes de alterar o parto.");
        }
    }
}

async function validarPartos(usuarioId, animal, antes, depois, session, crias) {
    const partos = lista => lista.filter(e => e.tipo === "parto");
    const anteriores = partos(antes);
    const atuais = partos(depois);
    if (anteriores.length === atuais.length && anteriores.every((p, i) =>
        p.data === atuais[i].data && p._id.equals(atuais[i]._id))) return;
    const [ficha] = await lactacaoDAO.listar(usuarioId, [animal._id], session);
    const ciclosAnteriores = ciclosDe(anteriores, ficha);
    // Um parto informado na aquisição pode ser detalhado depois em Matrizes.
    // Promova o ciclo inicial sem duplicar a produção nem perder sua secagem.
    const inicial = ficha?.inicial;
    if (inicial?.inicio && inicial.inicio === atuais[0]?.data) {
        if (anteriores.some(e => e._id.equals(atuais[0]._id))) {
            throw new ErroAplicacao(409, "A data já pertence à lactação inicial. Confira os dois partos.", "data");
        }
        ciclosAnteriores[0].partoId = String(atuais[0]._id);
        ficha.inicial = null;
        if (inicial.secagem) ficha.secagens.push({ partoId: String(atuais[0]._id), data: inicial.secagem });
        await conferir(usuarioId, animal, ficha, atuais, session, ciclosAnteriores, crias);
        await lactacaoDAO.salvar(usuarioId, animal._id, null, ficha.secagens, session);
        return;
    }
    await conferir(usuarioId, animal, ficha, atuais, session, ciclosAnteriores, crias);
}

async function salvar(usuarioId, id, corpo) {
    if (!ObjectId.isValid(id) || !Number.isSafeInteger(corpo?.revisao)) {
        throw new ErroAplicacao(400, "Confira a identificação e a revisão da ficha.");
    }
    return executarTransacao(async session => {
        // Serializa a definição de novilha com alterações da filiação e dos partos.
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) throw new ErroAplicacao(401, "Entre novamente.");
        const animal = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!animal || finalidadeAnimal(animal) !== "leite") throw new ErroAplicacao(404, "Leiteira não encontrada.");
        await boiDAO.registrarVinculos([animal._id], usuarioId, session);
        const [ficha = { inicial: null, secagens: [], revisao: 0 }] = await lactacaoDAO.listar(usuarioId, [animal._id], session);
        if (corpo.revisao !== ficha.revisao) throw new ErroAplicacao(409, "A lactação mudou. Reabra a ficha.");
        const eventos = await matrizDAO.listar(usuarioId, [animal._id], null, session);
        const anteriores = ciclosDe(eventos, ficha);
        if (Object.hasOwn(corpo, "inicial")) {
            if (ficha.inicial && corpo.inicial == null) {
                throw new ErroAplicacao(409, "Mantenha a situação inicial ou informe a correção.", "situacaoInicial");
            }
            ficha.inicial = validarInicial(corpo.inicial, animal, corpo.fuso);
        } else {
            const { partoId, secagem, inicio } = corpo;
            if (!partoId || !anteriores.some(c => c.partoId === partoId && c.inicio === inicio)) {
                throw new ErroAplicacao(409, "Parto indisponível. Reabra a ficha.");
            }
            if (secagem !== null && (!dataAteHoje(secagem, corpo.fuso) || secagem <= inicio)) {
                throw new ErroAplicacao(400, "Informe uma secagem após o parto e até hoje.", "secagem");
            }
            ficha.secagens = ficha.secagens.filter(s => s.partoId !== partoId);
            if (secagem) ficha.secagens.push({ partoId, data: secagem });
        }
        const crias = await partosService.nascimentos(String(animal._id), usuarioId, session);
        await conferir(usuarioId, animal, ficha, eventos, session, anteriores, crias);
        await lactacaoDAO.salvar(usuarioId, animal._id, ficha.inicial, ficha.secagens, session);
        return { success: true };
    });
}

module.exports = { indicadores, validarInicial, carregar, resumo, validarMedicao, validarPartos, salvar };
