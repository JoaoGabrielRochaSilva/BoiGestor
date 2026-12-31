const { ObjectId } = require("mongodb");
const { executarTransacao } = require("../config/database");
const boiDAO = require("../models/boiDAO");
const cruzamento = require("./cruzamentoService");
const geneticaDAO = require("../models/geneticaDAO");
const lactacao = require("./lactacaoService");
const partosService = require("./partosService");
const usuarioDAO = require("../models/usuarioDAO");
const matrizDAO = require("../models/matrizDAO");
const relatorioDAO = require("../models/relatorioDAO");
const { acompanhaReproducao, finalidadeAnimal } = require("../utils/tipoAnimal");
const { DIA_MS, dataCivil } = require("./relatorioService");

const matrizIndisponivel = { status: 404, mensagem: "Matriz não encontrada ou sem acompanhamento reprodutivo." };
const loteInvalido = { status: 404, mensagem: "Lote de matrizes não encontrado." };
const diasGestacaoEstimada = 283;
const tipos = ["cobertura", "diagnostico", "parto"];

function diaAdiante(data, dias) {
    return new Date(+dataCivil(data) + dias * DIA_MS).toISOString().slice(0, 10);
}

function ficha(animal) {
    return {
        leiteira: finalidadeAnimal(animal) === "leite",
        revisaoLote: animal.revisaoLoteMatrizes ?? 0,
        id: animal._id.toString(), nome: animal.nome, identificacao: animal.ID, raca: animal.raca,
        racaEstimada: animal.racaEstimada, loteId: animal.lote_matrizes_id?.toString() ?? null
    };
}

function eventoPublico(doc) {
    return {
        id: doc._id.toString(), revisao: doc.revisao ?? 0, tipo: doc.tipo, data: doc.data, metodo: doc.metodo,
        resultado: doc.resultado, partoPrevisto: doc.parto_previsto, crias: doc.crias,
        reprodutorId: doc.reprodutor_id?.toString() ?? null,
        reprodutor: doc.reprodutor_nome, observacao: doc.observacao
    };
}

function situacaoDaMatriz(eventos) {
    let situacao = "semRegistros";
    let partoPrevisto = null;
    let cobertura = null;
    for (const evento of eventos) {
        if (evento.tipo === "parto") {
            cobertura = null;
            situacao = "partoRegistrado";
            partoPrevisto = null;
        } else if (evento.tipo === "cobertura") {
            cobertura = evento.data;
            situacao = "aguardandoDiagnostico";
            partoPrevisto = null;
        } else if (evento.resultado === "negativa") {
            cobertura = null;
            situacao = "naoPrenha";
            partoPrevisto = null;
        } else {
            situacao = "prenhezConfirmada";
            partoPrevisto = evento.parto_previsto ?? partoPrevisto;
        }
    }
    // Derivar na leitura permite corrigir a cobertura sem alterar o diagnóstico gravado.
    if (situacao === "prenhezConfirmada" && !partoPrevisto && cobertura) {
        const estimativa = diaAdiante(cobertura, diasGestacaoEstimada);
        if (estimativa >= eventos.at(-1).data) return { situacao, partoPrevisto: estimativa, previsaoEstimada: true };
    }
    return { situacao, partoPrevisto };
}

function montarRelatorio(animais, eventos, inicio, fim) {
    const porMatriz = new Map(animais.map(animal => [animal.id, []]));
    const totais = { cobertura: 0, diagnostico: 0, parto: 0 };

    for (const evento of eventos) {
        const lista = porMatriz.get(evento.matriz_id.toString());
        if (!lista || evento.data > fim) continue;
        lista.push(evento);
        if (evento.data >= inicio) totais[evento.tipo]++;
    }

    const linhas = animais.map(animal => {
        const historico = porMatriz.get(animal.id);
        const ultimo = historico.at(-1);
        return {
            ...animal, ...situacaoDaMatriz(historico),
            ultimoEvento: ultimo ? { tipo: ultimo.tipo, data: ultimo.data, metodo: ultimo.metodo } : null
        };
    });
    const agenda = { inicio: diaAdiante(fim, 1), fim: diaAdiante(fim, 30) };
    const partosPrevistos = linhas.filter(linha =>
        linha.partoPrevisto && linha.partoPrevisto >= agenda.inicio && linha.partoPrevisto <= agenda.fim
    ).map(({ id, nome, identificacao, partoPrevisto, previsaoEstimada }) => ({
        id, nome, identificacao, partoPrevisto, ...(previsaoEstimada && { previsaoEstimada })
    }))
        .sort((a, b) => a.partoPrevisto.localeCompare(b.partoPrevisto) || a.nome.localeCompare(b.nome, "pt-BR"));
    return { linhas, totais, agenda, partosPrevistos };
}

function nomeDoador(animal) {
    return animal.nome || animal.registro || animal.ID || animal.raca || "Doador " + String(animal._id).slice(-6);
}

async function carregarOpcoes(usuarioId, incluirDoadores = true) {
    const [animais, lotes, familiares] = await Promise.all([
        boiDAO.listar(usuarioId), relatorioDAO.listarLotes(usuarioId, "matriz"),
        incluirDoadores ? geneticaDAO.listar(usuarioId) : null
    ]);
    await cruzamento.incluirRacasEstimadas(animais, () => familiares ?? geneticaDAO.listar(usuarioId));
    return {
        matrizes: animais.filter(acompanhaReproducao).map(ficha),
        doadoresExternos: (familiares ?? []).filter(item => item.origem === "externo" && item.sexo === "Macho")
            .map(item => ({ id: String(item._id), nome: nomeDoador(item) + " · Externo", identificacao: item.ID })),
        reprodutores: animais.filter(animal => finalidadeAnimal(animal) === "reprodutor").map(ficha),
        lotes: lotes.map(lote => ({ id: lote._id.toString(), nome: lote.nome, revisao: lote.revisao ?? 0 }))
    };
}

async function listar(usuarioId, inicio, fim, loteId) {
    const { matrizes, lotes } = await carregarOpcoes(usuarioId, false);
    if (loteId && !lotes.some(lote => lote.id === loteId)) return loteInvalido;

    const animais = loteId ? matrizes.filter(animal => animal.loteId === loteId) : matrizes;
    const eventos = animais.length
        ? await matrizDAO.listar(usuarioId, animais.map(animal => new ObjectId(animal.id)), fim) : [];
    const resultado = montarRelatorio(animais, eventos, inicio, fim);
    await incluirLactacoes(usuarioId, resultado.linhas.filter(a => a.leiteira), fim, eventos);
    return resultado;
}

async function incluirLactacoes(usuarioId, animais, fim, eventos, medicoes) {
    const fichas = await lactacao.carregar(usuarioId, animais);
    const porAnimal = new Map(animais.map(a => [a.id, []]));
    for (const evento of eventos) porAnimal.get(String(evento.matriz_id))?.push(evento);
    for (const animal of animais) {
        const historico = porAnimal.get(animal.id);
        const { situacao, partoPrevisto } = animal.leiteira && animal.situacao ? animal : situacaoDaMatriz(historico);
        animal.reproducao = situacao;
        animal.lactacao = lactacao.resumo(historico, fichas.get(animal.id), fim,
            animal.acompanhaReproducao === false ? null : partoPrevisto, medicoes);
    }
}

async function detalhe(usuarioId, id, ate) {
    const animal = await boiDAO.buscarPorId(id, usuarioId);
    if (!animal || !acompanhaReproducao(animal)) return matrizIndisponivel;

    await cruzamento.incluirRacasEstimadas([animal], async () => (await cruzamento.carregarIndice(usuarioId)).values());
    const eventos = await matrizDAO.listar(usuarioId, [animal._id], ate);
    const situacao = situacaoDaMatriz(eventos);
    const dados = ficha(animal);
    if (dados.leiteira) await incluirLactacoes(usuarioId, [dados], ate, eventos);
    const linhaDoTempo = eventos.reverse().map(eventoPublico);
    const partos = linhaDoTempo.filter(evento => evento.tipo === "parto");
    if (partos.length) {
        // A saída da cria do rebanho não libera uma nova vaga no mesmo parto.
        const maeId = String(animal._id);
        const crias = await partosService.nascimentos(maeId, usuarioId);
        const datas = new Map();
        for (const { nascimento } of crias) {
            datas.set(nascimento, (datas.get(nascimento) || 0) + 1);
        }
        for (const parto of partos) parto.criasVinculadas = datas.get(parto.data) || 0;
    }
    return { animal: dados, ...situacao, eventos: linhaDoTempo };
}

async function cadastrarLote(usuarioId, nome) {
    const estado = await relatorioDAO.salvarLote(usuarioId, null, {
        finalidade: "matriz", nome, chave: nome.normalize("NFC").toLowerCase(), dieta: "", meta: null
    });
    return estado === "duplicado" ? { status: 409, mensagem: "Já existe um lote de matrizes com esse nome.", campo: "nome" } : {};
}

function vincularLote(usuarioId, id, loteId, revisao) {
    return executarTransacao(async session => {
        const animal = await boiDAO.buscarPorId(id, usuarioId, session);
        if (!animal || !acompanhaReproducao(animal)) return matrizIndisponivel;
        if (revisao !== (animal.revisaoLoteMatrizes ?? 0)) {
            return { status: 409, mensagem: "O lote da matriz mudou. Atualize o relatório e confira o vínculo atual." };
        }
        const lote = loteId && await relatorioDAO.reservarLote(loteId, usuarioId, session);
        if (loteId && lote?.finalidade !== "matriz") return loteInvalido;

        await boiDAO.registrarVinculos([animal._id], usuarioId, session, {
            lote_matrizes_id: lote?._id ?? null, revisaoLoteMatrizes: revisao + 1
        });
        return {};
    });
}

function cicloValido(eventos) {
    let prenhe = false;
    for (const evento of eventos) {
        if (evento.tipo === "cobertura" && prenhe) return false;
        if (evento.tipo === "diagnostico") prenhe = evento.resultado === "confirmada";
        if (evento.tipo === "parto") prenhe = false;
    }
    return true;
}

async function validarHistorico(usuarioId, matriz, antes, depois, session) {
    depois.sort((a, b) => a.data.localeCompare(b.data) || a._id.toString().localeCompare(b._id.toString()));
    if (!cicloValido(depois)) {
        return { status: 409, mensagem: "Há uma prenhez confirmada nesse ciclo. Confira o diagnóstico ou o parto antes de registrar outra cobertura.", campo: "data" };
    }
    const temParto = evento => evento.tipo === "parto";
    if (!antes.some(temParto) && !depois.some(temParto)) return;
    const crias = await partosService.nascimentos(String(matriz._id), usuarioId, session);
    const conflito = partosService.validarEventos(antes, depois, crias);
    if (conflito) return conflito;
    await lactacao.validarPartos(usuarioId, matriz, antes, depois, session, crias);
}

async function salvarEvento(usuarioId, id, dados, opcoes) {
    const { eventoId, confirmarParentesco, doador, destino = id, revisao } = opcoes;
    const identificador = eventoId ?? new ObjectId();
    try {
        return await executarTransacao(async session => {
            const conta = await usuarioDAO.reservarEdicaoDoRebanho(usuarioId, session);
            if (!conta.matchedCount) return { status: 401, mensagem: "Entre novamente." };
            const origem = await boiDAO.buscarPorId(id, usuarioId, session);
            if (!origem || !acompanhaReproducao(origem)) return matrizIndisponivel;
            let historico = await matrizDAO.listar(usuarioId, [origem._id], null, session);
            const anterior = eventoId && historico.find(item => item._id.equals(eventoId));
            if (eventoId && !anterior) return { status: 404, mensagem: "Lançamento reprodutivo não encontrado." };
            if (anterior && revisao !== (anterior.revisao ?? 0)) {
                return { status: 409, mensagem: "O evento mudou. Reabra a linha do tempo." };
            }
            const transferir = !origem._id.equals(destino);
            if (!dados || transferir) {
                const restantes = historico.filter(item => !item._id.equals(eventoId));
                const falha = await validarHistorico(usuarioId, origem, historico, restantes, session);
                if (falha) return falha;
                if (!dados) {
                    await boiDAO.registrarVinculos([origem._id], usuarioId, session);
                    await matrizDAO.remover(anterior, session);
                    return { success: true };
                }
            }

            const matriz = transferir ? await boiDAO.buscarPorId(destino, usuarioId, session) : origem;
            if (!matriz || !acompanhaReproducao(matriz)) return matrizIndisponivel;
            if (transferir) historico = await matrizDAO.listar(usuarioId, [matriz._id], null, session);
            if (matriz.nascimento && dados.data <= matriz.nascimento) {
                return { status: 400, mensagem: "O evento deve ocorrer após o nascimento da matriz.", campo: "data" };
            }

            let nomeReprodutor = null;
            const animaisVinculados = transferir ? [origem._id, matriz._id] : [matriz._id];
            const novoDoador = doador && { ...doador, _id: new ObjectId(), sexo: "Macho", origem: "externo" };
            if (novoDoador) {
                nomeReprodutor = nomeDoador(novoDoador);
            } else if (dados.reprodutor_id) {
                const indice = await cruzamento.carregarIndice(usuarioId, session);
                const reprodutor = indice.get(String(dados.reprodutor_id));
                if (reprodutor?.nascimento && dados.data <= reprodutor.nascimento) {
                    return { status: 400, mensagem: "O evento deve ocorrer após o nascimento do reprodutor ou doador.", campo: "data" };
                }
                const doadorExterno = dados.metodo === "inseminacao" && reprodutor?.origem === "externo" &&
                    reprodutor.sexo === "Macho";
                if (doadorExterno || (reprodutor && !reprodutor.origem && finalidadeAnimal(reprodutor) === "reprodutor")) {
                    nomeReprodutor = nomeDoador(reprodutor);
                    if (!doadorExterno) animaisVinculados.push(reprodutor._id);
                    const alerta = cruzamento.parentesco(String(reprodutor._id), String(matriz._id), indice);
                    if (alerta.relacao && !confirmarParentesco) {
                        return {
                            status: 409, campo: "confirmarParentesco",
                            mensagem: alerta.relacao + ". Confira o parentesco e confirme para registrar o evento."
                        };
                    }
                } else if (!transferir && anterior?.metodo === dados.metodo && anterior.reprodutor_id?.equals(dados.reprodutor_id)) {
                    nomeReprodutor = anterior.reprodutor_nome;
                } else {
                    return { status: 404, mensagem: "Reprodutor ou doador indisponível para este método." };
                }
            }

            const registro = {
                ...dados, revisao: anterior ? (anterior.revisao ?? 0) + 1 : 0, reprodutor_id: novoDoador?._id ?? dados.reprodutor_id,
                _id: identificador, usuario_id: usuarioId, matriz_id: matriz._id, reprodutor_nome: nomeReprodutor
            };
            const outros = historico.filter(item => !item._id.equals(identificador));
            if (outros.some(item => item.data === dados.data && item.tipo === dados.tipo)) {
                return { status: 409, mensagem: "Já existe um lançamento desse tipo na data. Edite-o na linha do tempo.", campo: "data" };
            }
            const falha = await validarHistorico(usuarioId, matriz, historico, [...outros, registro], session);
            if (falha) return falha;

            // A escrita no reprodutor também serializa a operação com o total manual do dia.
            if (registro.metodo === "cobertura" && registro.reprodutor_id) {
                const manual = await relatorioDAO.totalManualCoberturas(usuarioId, registro.reprodutor_id, registro.data, session);
                if (manual) {
                    const outras = await matrizDAO.contarCoberturas(usuarioId, registro.reprodutor_id, registro.data, session, eventoId);
                    if (outras + 1 > manual.valor) {
                        return { status: 409, campo: "data",
                            mensagem: "Esta cobertura ultrapassa o total do dia. Corrija ou exclua o lançamento manual em Reprodutores." };
                    }
                }
            }

            if (novoDoador) await geneticaDAO.cadastrar(novoDoador, usuarioId, session);
            await boiDAO.registrarVinculos(animaisVinculados, usuarioId, session);
            await matrizDAO.salvar(registro, anterior, session);
            return { evento: eventoPublico(registro) };
        });
    } catch (erro) {
        if (erro.code === 11000) {
            return { status: 409, mensagem: "Já existe um lançamento desse tipo na data. Edite-o na linha do tempo.", campo: "data" };
        }
        throw erro;
    }
}

module.exports = {
    incluirLactacoes, tipos, montarRelatorio, situacaoDaMatriz, carregarOpcoes, listar, detalhe,
    cadastrarLote, vincularLote, salvarEvento
};
