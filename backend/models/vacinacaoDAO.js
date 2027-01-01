const { ObjectId } = require("mongodb");
const { referencias } = require("../utils/referencias");
const { getDB, executarTransacao } = require("../config/database");
const { ErroAplicacao } = require("../utils/ErroAplicacao");
const boiDAO = require("./boiDAO");

function filtroAnimal(boiId, usuarioId) {
    return { usuario_id: referencias(usuarioId), boi_id: referencias(boiId) };
}

function idsDosLotes(lotes) {
    return { $in: lotes.flatMap(lote => [lote._id, String(lote._id)]) };
}

// Prepara as coleções e impede que o mesmo animal receba duas linhas para a mesma dose do lote.
async function prepararColecoes() {
    const db = getDB();

    await Promise.all([
        db.collection("vacinas").createIndex({ usuario_id: 1, nome: 1 }),
        db.collection("lotes_vacinacao").createIndex({ usuario_id: 1, criado_em: -1 }),
        db.collection("aplicacoes_vacina").createIndex(
            { usuario_id: 1, lote_vacinacao_id: 1, boi_id: 1, numero_dose: 1 },
            { unique: true }
        )
    ]);
}

// Carrega o catálogo e os registros que alimentam as tabelas e os cards da aba.
async function listar(usuarioId) {
    const db = getDB();
    const filtro = { usuario_id: usuarioId };

    const [vacinas, lotes] = await Promise.all([
        db.collection("vacinas").find(filtro).sort({ nome: 1 }).toArray(),
        db.collection("lotes_vacinacao").find(filtro).sort({ criado_em: -1 }).toArray()
    ]);
    const aplicacoes = await db.collection("aplicacoes_vacina")
        .find({ usuario_id: referencias(usuarioId), lote_vacinacao_id: idsDosLotes(lotes) })
        .sort({ data_prevista: 1, numero_dose: 1 })
        .toArray();

    return { vacinas, lotes, aplicacoes };
}

// Usa o identificador do formulário para que uma nova tentativa retorne a mesma vacina.
async function cadastrarVacina(vacina) {
    const vacinas = getDB().collection("vacinas");

    return vacinas.findOneAndUpdate(
        { _id: vacina._id, usuario_id: vacina.usuario_id },
        { $setOnInsert: vacina },
        { upsert: true, returnDocument: "after" }
    );
}

function conferirRevisao(registro, revisao) {
    if (revisao !== (registro.revisao ?? 0)) {
        throw new ErroAplicacao(409, "O registro mudou. Atualize a lista antes de tentar novamente.");
    }
}

function identificarVacina(vacina) {
    return {
        id: vacina._id,
        revisao: vacina.revisao ?? 0,
        nome: vacina.nome,
        fabricante: vacina.fabricante ?? "",
        doenca_alvo: vacina.doenca_alvo ?? ""
    };
}

// Antes da primeira edição, preservar a última identificação conhecida das doses legadas.
function atualizarVacina(id, usuarioId, campos, revisao) {
    const db = getDB();
    return executarTransacao(async session => {
        const anterior = await buscarVacinaAtiva(id, usuarioId, session);
        if (!anterior) return null;
        conferirRevisao(anterior, revisao);
        const lotes = await db.collection("lotes_vacinacao").find(
            { usuario_id: usuarioId, vacina_id: id }, { session, projection: { _id: 1 } }
        ).toArray();
        if (lotes.length) {
            await db.collection("aplicacoes_vacina").updateMany({
                usuario_id: referencias(usuarioId), lote_vacinacao_id: idsDosLotes(lotes),
                data_aplicacao: { $ne: null }, vacina_aplicada: null
            }, { $set: { vacina_aplicada: identificarVacina(anterior) } }, { session });
        }
        return db.collection("vacinas").findOneAndUpdate(
            { _id: id, usuario_id: usuarioId }, { $set: campos, $inc: { revisao: 1 } },
            { session, returnDocument: "after" }
        );
    });
}

// Retira o cadastro da lista de ativos sem remover as referências do histórico.
function arquivarCadastro(colecao, id, usuarioId, revisao) {
    const registros = getDB().collection(colecao);
    return executarTransacao(async session => {
        const filtro = { _id: id, usuario_id: usuarioId, ativo: { $ne: false } };
        const registro = await registros.findOne(filtro, { session });
        if (!registro) return null;
        conferirRevisao(registro, revisao);
        return registros.findOneAndUpdate(filtro, { $set: { ativo: false }, $inc: { revisao: 1 } },
            { session, returnDocument: "after" });
    });
}

// Localiza uma vacina disponível para ser associada a um lote.
async function buscarVacinaAtiva(id, usuarioId, session) {
    return getDB().collection("vacinas").findOne(
        { _id: id, usuario_id: usuarioId, ativo: { $ne: false } },
        { session }
    );
}

// Monta as primeiras doses para animais da conta e guarda a identificação de cada um.
async function prepararPrimeirasDoses(lote, animaisIds, session) {
    if (!animaisIds.length) return [];

    const animais = await boiDAO.buscarPorIds(animaisIds, lote.usuario_id, session);
    if (animais.length !== animaisIds.length) return null;
    if (animais.some(boi => boi.nascimento && lote.data_primeira_dose < boi.nascimento)) {
        throw new ErroAplicacao(400, "A primeira dose não pode anteceder o nascimento dos animais selecionados.", "data_primeira_dose");
    }
    await boiDAO.registrarVinculos(animaisIds, lote.usuario_id, session);

    return animais.map(boi => ({
        usuario_id: lote.usuario_id,
        lote_vacinacao_id: lote._id,
        boi_id: boi._id,
        // Preserva a identificação no histórico caso o animal seja removido.
        boi_nome: boi.nome,
        boi_identificacao: boi.ID,
        numero_dose: 1,
        data_prevista: lote.data_primeira_dose,
        data_aplicacao: null
    }));
}

// O brinco pode ter mudado desde a dose anterior.
function criarProximaDose(aplicacao, animal, dataPrevista) {
    const { usuario_id, lote_vacinacao_id, boi_id, numero_dose } = aplicacao;
    return {
        usuario_id, lote_vacinacao_id, boi_id,
        boi_nome: animal.nome, boi_identificacao: animal.ID,
        numero_dose: numero_dose + 1,
        data_prevista: dataPrevista,
        data_aplicacao: null
    };
}

// Salva o lote e a primeira dose de cada animal na mesma transação.
async function cadastrarLote(lote) {
    const db = getDB();

    return executarTransacao(async session => {
        const lotes = db.collection("lotes_vacinacao");
        const existente = await lotes.findOne({ _id: lote._id, usuario_id: lote.usuario_id }, { session });
        if (existente) return existente;

        if (!await buscarVacinaAtiva(lote.vacina_id, lote.usuario_id, session)) return null;
        const aplicacoes = await prepararPrimeirasDoses(lote, lote.animais_ids, session);
        if (!aplicacoes) return null;

        await lotes.insertOne(lote, { session });
        await db.collection("aplicacoes_vacina").insertMany(aplicacoes, { session });
        return lote;
    });
}

// Altera o planejamento e mantém intactas as doses que já foram geradas.
async function atualizarLote(id, usuarioId, campos, calcularProximaData, revisao) {
    const db = getDB();
    const lotes = db.collection("lotes_vacinacao");
    const aplicacoes = db.collection("aplicacoes_vacina");

    return executarTransacao(async session => {
        const filtro = { _id: id, usuario_id: usuarioId, ativo: { $ne: false } };
        const lote = await lotes.findOne(filtro, { session });
        if (!lote) return { erro: "Lote não encontrado.", status: 404 };

        conferirRevisao(lote, revisao);
        const idsAtuais = new Set(lote.animais_ids.map(String));
        const idsEnviados = new Set(campos.animais_ids.map(String));
        if ([...idsAtuais].some(idAnimal => !idsEnviados.has(idAnimal))) {
            return { erro: "Os animais existentes devem permanecer vinculados ao lote.", status: 409 };
        }

        const doses = await aplicacoes.find({ usuario_id: referencias(usuarioId), lote_vacinacao_id: referencias(id) }, { session })
            .sort({ numero_dose: 1 })
            .toArray();
        if (!lote.vacina_id.equals(campos.vacina_id)) {
            if (doses.some(dose => dose.data_aplicacao)) {
                return { erro: "A vacina do lote já foi aplicada e deve permanecer no histórico.", status: 409 };
            }
            if (!await buscarVacinaAtiva(campos.vacina_id, usuarioId, session)) {
                return { erro: "Vacina indisponível para este lote.", status: 404 };
            }
        }

        if (doses.some(dose => dose.numero_dose > campos.quantidade_doses)) {
            return { erro: "A quantidade de doses precisa incluir as doses já geradas.", status: 409 };
        }

        const animaisNovos = campos.animais_ids.filter(idAnimal => !idsAtuais.has(String(idAnimal)));
        if (animaisNovos.length && !await buscarVacinaAtiva(campos.vacina_id, usuarioId, session)) {
            return { erro: "Selecione uma vacina ativa para adicionar animais ao lote.", status: 409 };
        }
        const novasDoses = await prepararPrimeirasDoses({ ...lote, ...campos }, animaisNovos, session);
        if (!novasDoses) return { erro: "Um dos novos animais não está disponível.", status: 404 };

        // Se o planejamento aumentou, retoma a agenda dos animais que já tinham concluído suas doses.
        const ultimasDoses = new Map(doses.map(dose => [String(dose.boi_id), dose]));
        const precisamDeDose = [...ultimasDoses.values()]
            .filter(dose => dose.data_aplicacao && dose.numero_dose < campos.quantidade_doses);
        const ids = precisamDeDose.filter(dose => ObjectId.isValid(dose.boi_id)).map(dose => new ObjectId(dose.boi_id));
        const animaisAtivos = ids.length
            ? await boiDAO.buscarPorIds(ids, usuarioId, session)
            : [];

        for (const animal of animaisAtivos) {
            const dose = ultimasDoses.get(String(animal._id));
            const data = calcularProximaData(dose.data_aplicacao, campos.intervalo_dias);
            if (!data) return { erro: "O intervalo ultrapassa as datas disponíveis na agenda.", status: 400 };
            novasDoses.push(criarProximaDose(dose, animal, data));
        }

        if (animaisAtivos.length) {
            await boiDAO.registrarVinculos(animaisAtivos.map(animal => animal._id), usuarioId, session);
        }
        await lotes.updateOne(filtro, { $set: campos, $inc: { revisao: 1 } }, { session });
        if (novasDoses.length) await aplicacoes.insertMany(novasDoses, { session });
        return { lote: { ...lote, ...campos, revisao: (lote.revisao ?? 0) + 1 } };
    });
}

// Prioriza o nome registrado na aplicação, mesmo que o catálogo tenha mudado.
function historicoAnimal(boiId, usuarioId) {
    const titulares = referencias(usuarioId).$in;
    return getDB().collection("aplicacoes_vacina").aggregate([
        { $match: filtroAnimal(boiId, usuarioId) },
        { $sort: { data_aplicacao: -1, data_prevista: -1 } },
        { $set: { loteId: { $convert: { input: "$lote_vacinacao_id", to: "objectId", onError: null } } } },
        { $lookup: { from: "lotes_vacinacao", localField: "loteId", foreignField: "_id", as: "lote" } },
        { $unwind: { path: "$lote", preserveNullAndEmptyArrays: true } },
        { $set: { vacinaId: { $convert: { input: "$lote.vacina_id", to: "objectId", onError: null } } } },
        { $lookup: { from: "vacinas", localField: "vacinaId", foreignField: "_id", as: "vacina" } },
        { $unwind: { path: "$vacina", preserveNullAndEmptyArrays: true } },
        { $project: {
            _id: 0, numero_dose: 1, data_aplicacao: 1, data_prevista: 1, cancelada_em: 1,
            nome: { $ifNull: ["$vacina_aplicada.nome", { $cond: [
                { $and: [{ $in: ["$lote.usuario_id", titulares] }, { $in: ["$vacina.usuario_id", titulares] }] },
                "$vacina.nome", null
            ] }] }
        } }
    ]).toArray();
}

// A identificação de saída vale para todo o histórico. Só as pendências são canceladas.
async function registrarSaidaAnimal(animal, usuarioId, session, arquivadoEm) {
    const aplicacoes = getDB().collection("aplicacoes_vacina");
    const filtro = filtroAnimal(animal._id, usuarioId);
    await aplicacoes.updateMany(filtro, {
        $set: { boi_nome: animal.nome, boi_identificacao: animal.ID }
    }, { session });
    return cancelarPendenciasSaida(animal._id, usuarioId, session, arquivadoEm);
}

function cancelarPendenciasSaida(boiId, usuarioId, session, arquivadoEm) {
    return getDB().collection("aplicacoes_vacina").updateMany(
        {
            ...filtroAnimal(boiId, usuarioId), data_aplicacao: null, cancelada_em: null,
            vacina_aplicada: null, animal_aplicado: null
        },
        { $set: { cancelada_em: arquivadoEm, motivoCancelamento: "saida_animal" } },
        { session }
    );
}

function temDoseAnterior(boiId, usuarioId, dia, session) {
    return getDB().collection("aplicacoes_vacina").findOne({
        ...filtroAnimal(boiId, usuarioId), cancelada_em: null,
        $or: [
            { data_aplicacao: { $lt: dia } },
            { data_aplicacao: null, data_prevista: { $lt: dia } }
        ]
    }, { session, projection: { _id: 1 } });
}

// A confirmação e o reagendamento compartilham a mesma ordem cronológica.
// Escrever no animal serializa essas operações com a correção do nascimento e a saída.
function atualizarAplicacao(id, usuarioId, dados, calcularProximaData) {
    const { data, confirmar, revisao, vacinaId, revisaoVacina, revisaoAnimal } = dados;
    const db = getDB();
    const aplicacoes = db.collection("aplicacoes_vacina");
    return executarTransacao(async session => {
        const filtro = { _id: id, usuario_id: referencias(usuarioId) };
        const aplicacao = await aplicacoes.findOne(filtro, { session });
        if (!aplicacao) return null;
        if (aplicacao.data_aplicacao) {
            // Uma repetição só é idempotente para o mesmo produto e a mesma data.
            const produto = aplicacao.vacina_aplicada;
            if (confirmar && aplicacao.data_aplicacao === data && vacinaId?.equals(produto?.id) &&
                produto.revisao === revisaoVacina) return aplicacao;
            throw new ErroAplicacao(409, "Esta dose já foi confirmada. Atualize a lista.");
        }

        if (!ObjectId.isValid(aplicacao.boi_id) || !ObjectId.isValid(aplicacao.lote_vacinacao_id)) {
            throw new ErroAplicacao(409, "Confira os vínculos do animal e do lote desta dose.");
        }
        const animal = await boiDAO.buscarPorId(aplicacao.boi_id, usuarioId, session);
        if (!animal || aplicacao.cancelada_em) {
            throw new ErroAplicacao(409, "Esta dose foi cancelada porque o animal saiu do rebanho.");
        }
        conferirRevisao(aplicacao, revisao);
        if ((animal.revisaoGenetica ?? 0) !== revisaoAnimal) {
            throw new ErroAplicacao(409, "A ficha do animal mudou. Atualize a lista e confira a dose.");
        }
        const campo = confirmar ? "data_aplicacao" : "data_prevista";
        if (animal.nascimento && data < animal.nascimento) {
            throw new ErroAplicacao(400, "A dose não pode anteceder o nascimento do animal.", campo);
        }
        const filtroLote = { _id: new ObjectId(aplicacao.lote_vacinacao_id), usuario_id: usuarioId };
        if (aplicacao.numero_dose > 1) {
            const anterior = await aplicacoes.findOne({
                ...filtroAnimal(aplicacao.boi_id, usuarioId),
                lote_vacinacao_id: referencias(aplicacao.lote_vacinacao_id), numero_dose: aplicacao.numero_dose - 1
            }, { session });
            if (!anterior?.data_aplicacao || data < anterior.data_aplicacao) {
                throw new ErroAplicacao(400, "Informe uma data a partir da aplicação da dose anterior.", campo);
            }
        }

        // A revisão da dose não muda quando o lote troca de produto ou o catálogo é editado.
        const lotes = db.collection("lotes_vacinacao");
        const lote = await lotes.findOne(filtroLote, { session });
        if (!lote || !vacinaId?.equals(lote.vacina_id)) {
            throw new ErroAplicacao(409, "Confira a vacina atual do lote. Atualize a lista e reabra a dose.");
        }
        // Itens arquivados continuam identificando as doses já geradas.
        const vacina = await db.collection("vacinas").findOne({ _id: lote.vacina_id, usuario_id: usuarioId }, { session });
        if (!vacina || (vacina.revisao ?? 0) !== revisaoVacina) {
            throw new ErroAplicacao(409, "O cadastro da vacina mudou. Atualize a lista e confira a dose.");
        }
        await boiDAO.registrarVinculos([animal._id], usuarioId, session);
        const campos = { [campo]: data, boi_nome: animal.nome, boi_identificacao: animal.ID };
        if (confirmar) {
            campos.vacina_aplicada = identificarVacina(vacina);
            campos.animal_aplicado = { nome: animal.nome, ID: animal.ID };
            await lotes.updateOne(filtroLote, { $inc: { revisao: 1 } }, { session });
            if (lote.ativo !== false && aplicacao.numero_dose < lote.quantidade_doses) {
                const proxima = calcularProximaData(data, lote.intervalo_dias);
                if (!proxima) throw new ErroAplicacao(400, "O intervalo do lote excede as datas disponíveis.", campo);
                await aplicacoes.insertOne(criarProximaDose(aplicacao, animal, proxima), { session });
            }
        }
        return aplicacoes.findOneAndUpdate(filtro, { $set: campos, $inc: { revisao: 1 } },
            { session, returnDocument: "after" });
    });
}

module.exports = {
    prepararColecoes,
    listar,
    cadastrarVacina,
    atualizarVacina,
    arquivarCadastro,
    cadastrarLote,
    atualizarLote,
    historicoAnimal,
    registrarSaidaAnimal,
    cancelarPendenciasSaida,
    temDoseAnterior,
    atualizarAplicacao
};
