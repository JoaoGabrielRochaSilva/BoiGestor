const vacinacaoDAO = require("../models/vacinacaoDAO");
const historicoDAO = require("../models/historicoDAO");
const lactacaoDAO = require("../models/lactacaoDAO");
const matrizDAO = require("../models/matrizDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { pesoDaPesagem } = require("../utils/pesagens");
const { sexoDoTipo } = require("../utils/tipoAnimal");
const { DIA_MS, dataCivil } = require("./relatorioService");

// Limites de consistência do cadastro, independentes da previsão de gestação.
const idadeMinimaParto = 365;
const intervaloMinimoPartos = 180;

function erroPartos(nascimento, datas, crias = []) {
    // Gêmeos, uma lactação inicial e o evento do mesmo dia representam um só parto.
    // A filiação restringe as datas possíveis sem criar eventos em Matrizes.
    if (crias.length) {
        const nascimentos = crias.map(cria => cria.nascimento).filter(Boolean);
        datas = [...new Set([...datas, ...nascimentos])].sort();
    }
    if (nascimento && datas.length && dataCivil(datas[0]) - dataCivil(nascimento) < idadeMinimaParto * DIA_MS) {
        return `Confira o nascimento. O primeiro parto deve ocorrer pelo menos ${idadeMinimaParto} dias depois.`;
    }
    if (datas.some((data, i) => i && dataCivil(data) - dataCivil(datas[i - 1]) < intervaloMinimoPartos * DIA_MS)) {
        return `Mantenha pelo menos ${intervaloMinimoPartos} dias entre partos. Para gêmeos, informe as crias no mesmo parto.`;
    }
}

async function validarAlteracao(original, animal, usuarioId, session) {
    const sexo = animal.sexo || sexoDoTipo(animal);
    const mudouSexo = sexo && sexo !== (original.sexo || sexoDoTipo(original));
    const nascimento = animal.nascimento;
    const mudouNascimento = nascimento && nascimento !== original.nascimento;
    if (!mudouSexo && !mudouNascimento) return;

    const id = original._id;
    const [ficha] = await lactacaoDAO.listar(usuarioId, [id], session);
    const eventos = await matrizDAO.listar(usuarioId, [id], null, session);
    if (mudouSexo) {
        const macho = sexo === "Macho";
        const conflito = macho ? eventos.length || ficha?.inicial || ficha?.secagens.length
            : await matrizDAO.temComoReprodutor(id, usuarioId, session);
        if (conflito || await relatorioDAO.temMedicao(usuarioId, String(id), macho ? "leite" : "reprodutor", session)) {
            return { status: 409, campo: animal.tipo !== original.tipo ? "tipo" : "sexo",
                mensagem: "O sexo ou tipo selecionado é incompatível com o histórico de reprodução ou produção do animal." };
        }
    }
    if (!mudouNascimento) return;
    const erro = mensagem => ({ status: 400, campo: "nascimento", mensagem });
    if (await matrizDAO.temEvento(id, usuarioId, session, nascimento)) {
        return erro("O nascimento deve ser anterior aos eventos reprodutivos do animal.");
    }
    const datas = eventos.filter(e => e.tipo === "parto").map(e => e.data);
    if (ficha?.inicial?.inicio) datas.unshift(ficha.inicial.inicio);
    const problema = erroPartos(nascimento, datas);
    if (problema) return erro(problema);
    if (await relatorioDAO.temMedicao(usuarioId, String(id), "leite", session, nascimento)) {
        return erro("O nascimento deve ser anterior à primeira produção de leite.");
    }
    if (await relatorioDAO.temMedicao(usuarioId, String(id), "reprodutor", session, nascimento)) {
        return erro("O nascimento deve ser anterior à primeira cobertura registrada.");
    }
    if (await relatorioDAO.temTratoAnterior(usuarioId, String(id), nascimento, session)) {
        return erro("Há tratos individuais anteriores ao nascimento informado.");
    }
    if (await vacinacaoDAO.temDoseAnterior(id, usuarioId, nascimento, session)) {
        return erro("Há doses aplicadas ou agendadas antes do nascimento informado. Confira a vacinação.");
    }
    const historico = await historicoDAO.buscarPorBoiId(String(id), usuarioId, session);
    if (historico.some(registro => {
        if (pesoDaPesagem(registro) === null) return false;
        const instante = new Date(registro.data_alteracao);
        const dia = registro.data_registro || (Number.isFinite(+instante) && instante.toISOString().slice(0, 10));
        return dia && dia < nascimento;
    })) {
        return erro("Há pesagens anteriores ao nascimento informado. Confira a linha do tempo.");
    }
}

module.exports = { erroPartos, validarAlteracao };
