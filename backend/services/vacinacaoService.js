const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { ObjectId } = require("mongodb");
const rebanhoService = require("./rebanhoService");
const boiDAO = require("../models/boiDAO");
const vacinacaoDAO = require("../models/vacinacaoDAO");

// Converte os identificadores recebidos no JSON para referências do MongoDB.
function lerId(valor) {
    return typeof valor === "string" && ObjectId.isValid(valor) ? new ObjectId(valor) : null;
}

// Verifica se a data civil existe e se está no formato usado pelo formulário.
function dataValida(valor) {
    if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith("0000")) {
        return false;
    }

    const data = new Date(`${valor}T00:00:00.000Z`);
    return Number.isFinite(data.getTime()) && data.toISOString().slice(0, 10) === valor;
}

// Usa UTC para somar dias civis sem variar com o horário de verão do servidor.
function somarDias(data, dias) {
    const resultado = new Date(`${data}T00:00:00.000Z`);
    resultado.setUTCDate(resultado.getUTCDate() + dias);
    if (!Number.isFinite(resultado.getTime()) || resultado.getUTCFullYear() > 9999) return null;
    return resultado.toISOString().slice(0, 10);
}

// Obtém o dia atual no fuso selecionado pelo navegador do produtor.
function obterHoje(fuso) {
    const partes = new Intl.DateTimeFormat("pt-BR", {
        timeZone: fuso,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());
    const campos = Object.fromEntries(partes.map(parte => [parte.type, parte.value]));
    return `${campos.year}-${campos.month}-${campos.day}`;
}

// Entrega os dados usados no catálogo, na agenda e no cadastro de lotes.
async function listar(usuarioId) {
    const [dados, bois] = await Promise.all([
        vacinacaoDAO.listar(usuarioId),
        rebanhoService.listar(usuarioId)
    ]);

    const animais = bois.map(({ _id, nome, ID, raca, racaEstimada, tipo, peso, producao, alimentacao }) => ({
        id: _id.toString(), nome, ID, raca, racaEstimada, tipo, peso, producao, alimentacao
    }));
    const animaisAtivos = new Set(animais.map(boi => boi.id));
    // Inclui pendências antigas de animais que foram removidos antes do cancelamento ser registrado.
    const aplicacoes = dados.aplicacoes.map(aplicacao => ({
        ...aplicacao,
        cancelada: !aplicacao.data_aplicacao && (Boolean(aplicacao.cancelada_em) || !animaisAtivos.has(String(aplicacao.boi_id)))
    }));
    return { ...dados, aplicacoes, animais };
}

// Valida os campos compartilhados entre o cadastro e a edição da vacina.
function validarVacina(dados) {
    const { nome, fabricante = "", doenca_alvo = "", observacoes = "" } = dados;
    if (typeof nome !== "string" || !nome.trim() || nome.trim().length > 100 ||
        typeof fabricante !== "string" || fabricante.trim().length > 100) {
        return { erro: "Informe o nome da vacina e use até 100 caracteres no nome e no fabricante." };
    }

    if (typeof doenca_alvo !== "string" || doenca_alvo.trim().length > 150 ||
        typeof observacoes !== "string" || observacoes.trim().length > 1000) {
        return { erro: "Use até 150 caracteres na doença-alvo e 1.000 nas observações." };
    }

    return { campos: {
        nome: nome.trim(),
        fabricante: fabricante.trim(),
        doenca_alvo: doenca_alvo.trim(),
        observacoes: observacoes.trim()
    } };
}

// Cadastra a vacina com os dados validados da ficha.
async function cadastrarVacina(usuarioId, corpo) {
    const id = lerId(corpo?.id);
    const ficha = validarVacina(corpo || {});
    if (!id || ficha.erro) throw new ErroAplicacao(400, ficha.erro || "Identificador de cadastro inválido.");

    const vacina = await vacinacaoDAO.cadastrarVacina({
        _id: id,
        usuario_id: usuarioId,
        ...ficha.campos,
        ativo: true,
        criado_em: new Date()
    });

    return { vacina };
}

// Atualiza a ficha sem trocar o identificador referenciado pelos lotes.
async function atualizarVacina(usuarioId, identificador, corpo) {
    const id = lerId(identificador);
    const ficha = validarVacina(corpo || {});
    if (!id || ficha.erro) throw new ErroAplicacao(400, ficha.erro || "Identificador da vacina inválido.");

    const vacina = await vacinacaoDAO.atualizarVacina(id, usuarioId, ficha.campos);
    if (!vacina) throw new ErroAplicacao(404, "Vacina não encontrada.");
    return { vacina };
}

// Retira uma vacina do catálogo ativo usando a mesma referência no histórico.
async function excluirVacina(usuarioId, identificador) {
    const id = lerId(identificador);
    if (!id) throw new ErroAplicacao(400, "Identificador da vacina inválido.");
    const vacina = await vacinacaoDAO.arquivarCadastro("vacinas", id, usuarioId);
    if (!vacina) throw new ErroAplicacao(404, "Vacina não encontrada.");
    return { success: true };
}

// Valida os campos compartilhados entre o cadastro e a edição do planejamento.
function validarLote(dados) {
    const { nome, vacina_id, animais_ids, quantidade_doses, intervalo_dias, data_primeira_dose } = dados;
    const vacinaId = lerId(vacina_id);
    const animaisIds = Array.isArray(animais_ids) ? animais_ids.map(lerId) : [];
    const intervaloMinimo = quantidade_doses === 1 ? 0 : 1;

    if (typeof nome !== "string" || !nome.trim() || nome.trim().length > 100 ||
        !vacinaId || !animaisIds.length || animaisIds.some(id => !id) || !dataValida(data_primeira_dose) ||
        !Number.isSafeInteger(quantidade_doses) || quantidade_doses < 1 ||
        !Number.isSafeInteger(intervalo_dias) || intervalo_dias < intervaloMinimo) {
        return { erro: "Preencha o lote, selecione os animais e confira as datas e o intervalo." };
    }

    if (!somarDias(data_primeira_dose, (quantidade_doses - 1) * intervalo_dias)) {
        return { erro: "A quantidade de doses e o intervalo excedem as datas disponíveis na agenda.", campo: "quantidade_doses" };
    }

    const animaisUnicos = [...new Map(animaisIds.map(id => [id.toString(), id])).values()];
    return { campos: {
        nome: nome.trim(),
        vacina_id: vacinaId,
        animais_ids: animaisUnicos,
        quantidade_doses,
        intervalo_dias: quantidade_doses === 1 ? 0 : intervalo_dias,
        data_primeira_dose
    } };
}

// Cadastra o planejamento e a primeira dose dos animais selecionados.
async function cadastrarLote(usuarioId, corpo) {
    const id = lerId(corpo?.id);
    const plano = validarLote(corpo || {});
    if (!id || plano.erro) throw new ErroAplicacao(400, plano.erro || "Identificador de cadastro inválido.", plano.campo);

    const lote = await vacinacaoDAO.cadastrarLote({
        _id: id,
        usuario_id: usuarioId,
        ...plano.campos,
        ativo: true,
        criado_em: new Date()
    });

    if (!lote) throw new ErroAplicacao(404, "A vacina ou um dos animais não está disponível para este lote.");
    return { lote };
}

// Altera um planejamento respeitando as aplicações existentes.
async function atualizarLote(usuarioId, identificador, corpo) {
    const id = lerId(identificador);
    const plano = validarLote(corpo || {});
    if (!id || plano.erro) throw new ErroAplicacao(400, plano.erro || "Identificador do lote inválido.", plano.campo);

    const resultado = await vacinacaoDAO.atualizarLote(id, usuarioId, plano.campos, somarDias);
    if (resultado.erro) throw new ErroAplicacao(resultado.status, resultado.erro);
    return { lote: resultado.lote };
}

// Retira um lote do planejamento ativo mantendo as aplicações registradas.
async function excluirLote(usuarioId, identificador) {
    const id = lerId(identificador);
    if (!id) throw new ErroAplicacao(400, "Identificador do lote inválido.");
    const lote = await vacinacaoDAO.arquivarCadastro("lotes_vacinacao", id, usuarioId);
    if (!lote) throw new ErroAplicacao(404, "Lote não encontrado.");
    return { success: true };
}

// Atualiza a data prevista ou confirma a dose usando a data em que ela foi aplicada.
async function atualizarAplicacao(usuarioId, identificador, corpo) {
    const id = lerId(identificador);
    const { data_prevista, data_aplicacao, fuso } = corpo || {};
    const confirmar = data_aplicacao !== undefined;

    if (!id || !dataValida(confirmar ? data_aplicacao : data_prevista) ||
        (confirmar && data_prevista !== undefined)) {
        throw new ErroAplicacao(400, "Informe uma data válida para aplicar ou reagendar a dose.");
    }

    const aplicacao = await vacinacaoDAO.buscarAplicacao(id, usuarioId);
    if (!aplicacao) throw new ErroAplicacao(404, "Aplicação não encontrada.");

    if (!confirmar) {
        if (aplicacao.cancelada_em || !await boiDAO.buscarPorId(aplicacao.boi_id, usuarioId)) {
            throw new ErroAplicacao(409, "Esta dose foi cancelada porque o animal saiu do rebanho.");
        }
        const atualizada = await vacinacaoDAO.reagendarAplicacao(id, usuarioId, data_prevista);
        if (!atualizada) throw new ErroAplicacao(409, "A dose foi aplicada ou cancelada. Atualize a lista.");
        return { aplicacao: atualizada };
    }

    let hoje;
    if (fuso != null && (typeof fuso !== "string" || fuso.length > 80)) {
        throw new ErroAplicacao(400, "Fuso horário inválido.");
    }
    try {
        hoje = obterHoje(fuso ?? "UTC");
    } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        throw new ErroAplicacao(400, "Fuso horário inválido.");
    }

    if (data_aplicacao > hoje) throw new ErroAplicacao(400, "A data de aplicação não pode estar no futuro.", "data_aplicacao");

    const resultado = await vacinacaoDAO.confirmarAplicacao(id, usuarioId, data_aplicacao, somarDias);
    if (!resultado) throw new ErroAplicacao(404, "Aplicação não encontrada.");
    if (resultado.cancelada) throw new ErroAplicacao(409, "Esta dose foi cancelada porque o animal saiu do rebanho.");
    if (resultado.conflito) throw new ErroAplicacao(409, "Esta dose já foi confirmada em outra data.");
    if (resultado.ordemInvalida) throw new ErroAplicacao(400, "A aplicação deve ocorrer na data da dose anterior ou depois.", "data_aplicacao");
    if (resultado.proximaDataInvalida) {
        throw new ErroAplicacao(400, "O intervalo do lote ultrapassa as datas disponíveis na agenda.", "data_aplicacao");
    }
    return { aplicacao: resultado.aplicacao };
}

module.exports = {
    listar,
    cadastrarVacina,
    atualizarVacina,
    excluirVacina,
    cadastrarLote,
    atualizarLote,
    excluirLote,
    atualizarAplicacao
};
