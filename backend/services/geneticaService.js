const { naoInformada } = require("../utils/racas");
const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const usuarioDAO = require("../models/usuarioDAO");
const partos = require("./partosService");
const { validarAlteracao, erroPartos } = require("./integridadeAnimal");
const matrizDAO = require("../models/matrizDAO");
const boiDAO = require("../models/boiDAO");
const geneticaDAO = require("../models/geneticaDAO");
const { sexoDoTipo } = require("../utils/tipoAnimal");
const { incluirRacasEstimadas } = require("./cruzamentoService");

async function listar(usuarioId) {
    const familiares = await geneticaDAO.listar(usuarioId);
    await incluirRacasEstimadas(familiares, () => boiDAO.listarGenealogia(usuarioId));
    return familiares.map(({ _id, ...dados }) => ({ id: _id.toString(), ...dados }));
}

// A identificação resumida é usada pelas tabelas, filtros e gráficos do rebanho.
// Mantém o nome de uma ficha antiga se apenas os percentuais forem corrigidos.
function sincronizarRaca(dados, original) {
    const rotulo = itens => itens.map(item => item.raca).join(" × ");
    if (dados.composicao) {
        const nomes = rotulo(dados.composicao);
        dados.raca = original?.composicao && rotulo(original.composicao) === nomes ? original.raca : nomes;
        return;
    }
    // Uma edição de outro campo pode manter a identificação anterior sem percentuais.
    if (dados.composicao === undefined && (dados.raca === undefined || dados.raca === original?.raca)) return;
    if (original?.composicao && dados.composicao === undefined) {
        return invalido("raca", "Revise os percentuais antes de alterar a raça.");
    }
    if (dados.raca && dados.raca !== naoInformada) {
        return invalido("raca", "Selecione uma raça da lista e informe o percentual.");
    }
    if (dados.composicao === null && dados.raca === undefined) {
        dados.raca = original?.origem === "externo" ? "" : naoInformada;
    }
}

function invalido(campo, mensagem) {
    return { status: 400, mensagem, campo };
}

// Percorre cada ramo sem recursão, inclusive quando há gerações sem data.
function validarArvore(animal, registros, original) {
    const id = animal._id.toString();
    const indice = new Map(registros.map(item => [item._id.toString(), item]));
    const filhos = new Map();
    for (const item of registros) {
        for (const vinculo of [item.paiId, item.maeId]) {
            if (!vinculo) continue;
            if (!filhos.has(vinculo)) filhos.set(vinculo, []);
            filhos.get(vinculo).push(item);
        }
    }

    const sexo = animal.sexo || sexoDoTipo(animal);
    const crias = filhos.get(id) || [];
    if (crias.some(cria => (cria.paiId === id && sexo === "Fêmea") || (cria.maeId === id && sexo === "Macho"))) {
        return invalido("sexo", "Confira o sexo e o tipo. Há descendentes vinculados a este animal.");
    }

    let limite;
    const visitados = new Set();
    const fila = [...crias];
    while (fila.length) {
        const cria = fila.pop();
        if (visitados.has(cria)) continue;
        visitados.add(cria);
        if (cria.nascimento && (!limite || cria.nascimento < limite)) limite = cria.nascimento;
        for (const filho of filhos.get(cria._id.toString()) || []) fila.push(filho);
    }
    if (limite && animal.nascimento && limite <= animal.nascimento) {
        return invalido("nascimento", "O nascimento deve ser anterior ao dos descendentes.");
    }
    if (animal.nascimento && animal.nascimento !== original?.nascimento) {
        const problema = erroPartos(animal.nascimento, [], crias.filter(cria => cria.maeId === id));
        if (problema) return invalido("nascimento", problema);
    }

    limite = animal.nascimento || limite;
    for (const [campo, esperado] of [["paiId", "Macho"], ["maeId", "Fêmea"]]) {
        const referencia = animal[campo];
        if (!referencia) continue;
        const familiar = indice.get(referencia);
        if (!familiar) return invalido(campo, "Familiar não encontrado nesta conta.");
        const sexoFamiliar = familiar.sexo || sexoDoTipo(familiar);
        const oposto = campo === "paiId" ? "maeId" : "paiId";
        if (animal[oposto] === referencia || (sexoFamiliar && sexoFamiliar !== esperado) ||
            filhos.get(referencia)?.some(item => item[oposto] === referencia && item._id.toString() !== id)) {
            return invalido(campo, "Confira o sexo e os vínculos do familiar selecionado.");
        }
        if (referencia === id || visitados.has(familiar)) {
            return invalido(campo, "O próprio animal ou um descendente não pode ser seu antepassado.");
        }

        const ancestrais = [familiar];
        const vistos = new Set();
        while (limite && ancestrais.length) {
            const item = ancestrais.pop();
            if (!item || vistos.has(item)) continue;
            vistos.add(item);
            if (item.nascimento && item.nascimento >= limite) {
                return invalido(campo, "Os antepassados devem ter nascido antes dos descendentes.");
            }
            ancestrais.push(indice.get(item.paiId), indice.get(item.maeId));
        }
    }

    if (animal.maeId && animal.nascimento && (animal.maeId !== original?.maeId ||
        animal.nascimento !== original?.nascimento || animal.filiacaoMae !== original?.filiacaoMae)) {
        const mae = indice.get(animal.maeId);
        const outrasCrias = (filhos.get(animal.maeId) || []).filter(cria =>
            cria.maeId === animal.maeId && cria._id.toString() !== id);
        const problema = erroPartos(mae.nascimento, [animal.nascimento], outrasCrias);
        if (problema) return invalido("nascimento", problema);
    }
}

// A reserva da conta na transação do rebanho serializa mudanças concorrentes da árvore.
async function preparar(campos, original, usuarioId, session, opcoesParto) {
    const dados = { ...campos };
    const animal = { ...original, ...dados };
    const esperado = sexoDoTipo(animal);
    if (animal.sexo && esperado && animal.sexo !== esperado) {
        return invalido("sexo", "O sexo informado é incompatível com o tipo do animal.");
    }

    if (original) {
        const conflito = await validarAlteracao(original, animal, usuarioId, session);
        if (conflito) return conflito;
    }
    if (animal.desmama && animal.nascimento && animal.desmama.data < animal.nascimento) {
        return invalido(dados.desmama ? "dataDesmama" : "nascimento", "A desmama não pode ocorrer antes do nascimento.");
    }

    // Uma classificação pertence ao vínculo ou à data atual e não acompanha uma troca.
    for (const [campo, classe, padrao] of [
        ["nascimento", "precisaoNascimento", "conhecido"],
        ["paiId", "filiacaoPai", "informada"], ["maeId", "filiacaoMae", "informada"]
    ]) {
        if (!animal[campo] && dados[classe]) return invalido(campo, "Preencha o campo antes de classificá-lo.");
        if (campo in dados && dados[campo] !== original?.[campo] && !(classe in dados)) {
            dados[classe] = dados[campo] ? padrao : null;
        }
    }

    const externos = [];
    for (const [campo, sexo] of [["paiId", "Macho"], ["maeId", "Fêmea"]]) {
        if (!dados[campo] || typeof dados[campo] !== "object") continue;
        const externo = { ...dados[campo], _id: new ObjectId(), sexo, origem: "externo" };
        externos.push(externo);
        dados[campo] = externo._id.toString();
    }
    if (original || dados.paiId || dados.maeId) {
        const registros = await boiDAO.listarGenealogia(usuarioId, session);
        const familiares = await geneticaDAO.listar(usuarioId, session);
        const erro = validarArvore({ _id: new ObjectId(), ...original, ...dados }, registros.concat(familiares, externos), original);
        if (erro) return erro;
    }
    if (!original?.origem) {
        const falha = await partos.validarCria({ ...original, ...dados }, original, usuarioId, session, opcoesParto);
        if (falha) return falha;
    }
    return { dados, externos };
}

function validarReferencia(original, { vinculo, revisaoGenetica }) {
    if (vinculo && original[vinculo.campo] !== vinculo.id) {
        return { status: 409, mensagem: "O vínculo mudou. Atualize a árvore." };
    }
    if (revisaoGenetica !== (original.revisaoGenetica ?? 0)) {
        return { status: 409, mensagem: "A ficha do animal mudou. Atualize a página antes de continuar." };
    }
}

function atualizarExterno(id, usuarioId, campos, referencia) {
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) return { status: 401, mensagem: "Entre novamente na sua conta." };
        const original = await geneticaDAO.buscarExterno(id, usuarioId, session);
        if (!original) return { status: 404, mensagem: "Animal externo não encontrado." };
        const conflito = validarReferencia(original, referencia);
        if (conflito) return conflito;
        const erroRaca = sincronizarRaca(campos, original);
        if (erroRaca) return erroRaca;
        const atualizado = { ...original, ...campos };
        if (![atualizado.nome, atualizado.ID, atualizado.raca, atualizado.registro, atualizado.central,
            atualizado.fazenda, atualizado.observacao].some(Boolean)) {
            return invalido("nome", "Mantenha ao menos um dado de identificação do familiar.");
        }
        const familia = await preparar(campos, original, usuarioId, session);
        if (familia.mensagem) return familia;
        for (const externo of familia.externos) await geneticaDAO.cadastrar(externo, usuarioId, session);
        return geneticaDAO.atualizarExterno(id, usuarioId, familia.dados, session);
    });
}

async function preservar(animal, usuarioId, session, motivoSaida) {
    const { _id, nome, ID, raca, nascimento, paiId, maeId, composicao, precisaoNascimento,
        filiacaoPai, filiacaoMae, procedencia, desmama, peso, tipo, acompanhar_reproducao } = animal;
    const id = _id.toString();
    if (!motivoSaida && !paiId && !maeId && !await boiDAO.temFilhos(id, usuarioId, session) &&
        !await geneticaDAO.temFilhos(id, usuarioId, session) && !await matrizDAO.temEvento(_id, usuarioId, session)) return;
    await geneticaDAO.cadastrar({
        _id, nome, ID, raca, nascimento, paiId, maeId, composicao, precisaoNascimento,
        filiacaoPai, filiacaoMae, procedencia, desmama, peso, tipo, acompanhar_reproducao, motivoSaida,
        sexo: animal.sexo || sexoDoTipo(animal), origem: "arquivado"
    }, usuarioId, session);
}

function removerExterno(id, usuarioId, revisaoGenetica) {
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) return { status: 401, mensagem: "Entre novamente." };
        const familiar = await geneticaDAO.buscarExterno(id, usuarioId, session);
        if (!familiar) return { status: 404, mensagem: "Familiar externo não encontrado." };
        const conflito = validarReferencia(familiar, { revisaoGenetica });
        if (conflito) return conflito;
        if (await boiDAO.temFilhos(String(id), usuarioId, session) ||
            await geneticaDAO.temFilhos(String(id), usuarioId, session)) {
            return { status: 409, mensagem: "Este familiar possui descendentes vinculados. Confira também as fichas arquivadas." };
        }
        if (await matrizDAO.temEvento(id, usuarioId, session)) {
            return { status: 409, mensagem: "Este familiar participa de eventos reprodutivos e não pode ser excluído." };
        }
        await geneticaDAO.removerExterno(id, usuarioId, session);
        return { success: true };
    });
}

module.exports = {
    listar, validarReferencia, sincronizarRaca, preparar, preservar, validarArvore,
    atualizarExterno, removerExterno
};
