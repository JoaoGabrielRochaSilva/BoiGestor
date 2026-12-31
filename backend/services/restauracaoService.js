const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const { finalidadeAnimal, acompanhaReproducao, tipoDeCadastro } = require("../utils/tipoAnimal");
const { pesoDaPesagem } = require("../utils/pesagens");
const usuarioDAO = require("../models/usuarioDAO");
const boiDAO = require("../models/boiDAO");
const geneticaDAO = require("../models/geneticaDAO");
const historicoDAO = require("../models/historicoDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { validarArvore } = require("./geneticaService");
const { recuperarFicha } = require("./arquivadosService");

function validarReferencias(itens) {
    if (!Array.isArray(itens) || !itens.length || itens.length > 50) {
        throw new ErroAplicacao(400, "Envie de 1 a 50 animais por solicitação.");
    }
    const ids = new Set();
    for (const item of itens) {
        if (typeof item?.id !== "string" || !ObjectId.isValid(item.id) || ids.has(item.id.toLowerCase()) ||
            !Number.isSafeInteger(item.revisaoArquivo) || item.revisaoArquivo < 0) {
            throw new ErroAplicacao(400, "Confira as identificações e revisões dos arquivos.");
        }
        ids.add(item.id.toLowerCase());
    }
}

async function conferirLotes(animal, usuarioId, session, avisos) {
    // Na gravação, reserve o lote para disputar a mesma escrita de uma exclusão concorrente.
    const buscar = session ? relatorioDAO.reservarLote : relatorioDAO.buscarLote;
    async function conferir(id, finalidade, nome) {
        const lote = ObjectId.isValid(id) && await buscar(new ObjectId(id), usuarioId, session);
        if (lote && finalidade && lote.finalidade === finalidade) return lote._id;
        avisos.push("O lote de " + nome + " não está disponível. O animal voltará sem esse vínculo.");
        return null;
    }
    if (animal.relatorio?.lote_id) {
        animal.relatorio.lote_id = await conferir(animal.relatorio.lote_id, finalidadeAnimal(animal), "desempenho");
    }
    if (animal.lote_matrizes_id) {
        const finalidade = acompanhaReproducao(animal) ? "matriz" : null;
        animal.lote_matrizes_id = await conferir(animal.lote_matrizes_id, finalidade, "matrizes");
    }
}

async function lerArvore(usuarioId, session) {
    const ativos = await boiDAO.listarGenealogia(usuarioId, session);
    const familiares = await geneticaDAO.listar(usuarioId, session);
    return { registros: ativos.concat(familiares), brincos: new Set(ativos.map(ativo => String(ativo.ID))) };
}

async function preparar(usuarioId, item, session, previa) {
    const id = new ObjectId(item.id);
    const arquivo = await geneticaDAO.buscarArquivoCompleto(id, usuarioId, session);
    if (!arquivo) throw new ErroAplicacao(404, "Animal arquivado não encontrado.");
    if (item.revisaoArquivo !== (arquivo.revisaoArquivo ?? 0)) {
        throw new ErroAplicacao(409, "O arquivo mudou. Atualize a lista e confira a saída.");
    }
    if (arquivo.versaoArquivo != null && arquivo.versaoArquivo !== 1) {
        throw new ErroAplicacao(409, "Versão do arquivo não reconhecida.");
    }
    const animal = recuperarFicha(arquivo);
    const avisos = [];
    if (arquivo.motivoSaida === "morte") avisos.push("A saída foi registrada como morte. Confirme apenas para corrigir esse registro.");
    if (!arquivo.versaoArquivo) avisos.push("Arquivo antigo. Confira os dados de manejo após restaurar.");
    if (!animal.peso) {
        const ultima = await historicoDAO.buscarUltimaPesagem(item.id, usuarioId, session);
        if (ultima) animal.peso = pesoDaPesagem(ultima);
    }
    animal.peso = Number(animal.peso);
    if (typeof animal.nome !== "string" || !animal.nome.trim() || typeof animal.raca !== "string" ||
        !animal.raca.trim() || !Number.isFinite(animal.peso) || animal.peso <= 0 ||
        (!tipoDeCadastro(animal.tipo) && !finalidadeAnimal(animal))) {
        throw new ErroAplicacao(409, "Ficha incompleta. Confira nome, raça, tipo e peso antes de restaurar.");
    }

    const arvore = previa ?? await lerArvore(usuarioId, session);
    const erro = validarArvore(animal, arvore.registros, arquivo);
    if (erro) throw new ErroAplicacao(409, erro.mensagem);
    await conferirLotes(animal, usuarioId, session, avisos);
    animal.ID = String(item.novoID ?? animal.ID ?? "").trim();
    const conflitoID = !animal.ID || arvore.brincos.has(animal.ID);
    return { animal, arquivo, avisos, conflitoID };
}

async function analisar(usuarioId, itens) {
    validarReferencias(itens);
    const arvore = await lerArvore(usuarioId);
    const resultados = [];
    for (const { id, revisaoArquivo } of itens) {
        try {
            const { animal, avisos, conflitoID } = await preparar(usuarioId, { id, revisaoArquivo }, null, arvore);
            resultados.push({ id, ID: animal.ID, avisos, conflitoID });
        } catch (erro) {
            if (!(erro instanceof ErroAplicacao)) throw erro;
            resultados.push({ id, erro: erro.message });
        }
    }
    return resultados;
}

function restaurar(usuarioId, item, emLote = false) {
    validarReferencias([item]);
    if (item.novoID !== undefined && (typeof item.novoID !== "string" || !item.novoID.trim())) {
        throw new ErroAplicacao(400, "Informe um ID de manejo válido.", "novoID");
    }
    return executarTransacao(async session => {
        const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
        if (!conta.matchedCount) throw new ErroAplicacao(401, "Entre novamente na sua conta.");
        const { animal, arquivo, avisos, conflitoID } = await preparar(usuarioId, item, session);
        if (avisos.length && (emLote || !Array.isArray(item.avisosConfirmados) ||
            avisos.some(aviso => !item.avisosConfirmados.includes(aviso)))) {
            throw new ErroAplicacao(409, avisos.join(" ") + " Revise a restauração individual.");
        }
        if (conflitoID) throw new ErroAplicacao(409, "ID ausente ou já em uso. Informe outro ID.", "novoID");

        const retirada = await geneticaDAO.retirarArquivo(animal._id, usuarioId, item.revisaoArquivo, session);
        if (!retirada.deletedCount) throw new ErroAplicacao(409, "O arquivo mudou. Atualize a lista.");
        await boiDAO.cadastrar({ ...animal, usuario_id: usuarioId }, session);
        await historicoDAO.registrar({
            usuario_id: usuarioId, boi_id: String(animal._id), tipo_registro: "retorno",
            data_alteracao: new Date(), arquivadoEm: arquivo.arquivadoEm ?? null,
            motivoSaida: arquivo.motivoSaida ?? null, IDAnterior: arquivo.ID, ID: animal.ID
        }, session);
        return { success: true, id: item.id, ID: animal.ID };
    });
}

// Cada retorno é independente. Uma alteração posterior à prévia não desfaz os demais.
async function restaurarLote(usuarioId, itens) {
    validarReferencias(itens);
    const resultados = [];
    for (const { id, revisaoArquivo } of itens) {
        try {
            resultados.push(await restaurar(usuarioId, { id, revisaoArquivo }, true));
        } catch (erro) {
            if (!(erro instanceof ErroAplicacao) || erro.status === 401) throw erro;
            resultados.push({ id, success: false, erro: erro.message });
        }
    }
    return resultados;
}

module.exports = { analisar, restaurar, restaurarLote };
