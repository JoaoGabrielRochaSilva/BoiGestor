const { getDB, executarTransacao } = require("../config/database");
const boiDAO = require("./boiDAO");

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
        .find({ ...filtro, lote_vacinacao_id: { $in: lotes.map(lote => lote._id) } })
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

// Atualiza a ficha da vacina mantendo o identificador usado pelos lotes.
async function atualizarVacina(id, usuarioId, campos) {
    return getDB().collection("vacinas").findOneAndUpdate(
        { _id: id, usuario_id: usuarioId, ativo: { $ne: false } },
        { $set: campos },
        { returnDocument: "after" }
    );
}

// Retira o cadastro da lista de ativos sem remover as referências do histórico.
async function arquivarCadastro(colecao, id, usuarioId) {
    return getDB().collection(colecao).findOneAndUpdate(
        { _id: id, usuario_id: usuarioId },
        { $set: { ativo: false } },
        { returnDocument: "after" }
    );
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

// Cria a dose seguinte mantendo as referências e a identificação da aplicação anterior.
function criarProximaDose(aplicacao, dataPrevista) {
    const { usuario_id, lote_vacinacao_id, boi_id, boi_nome, boi_identificacao, numero_dose } = aplicacao;
    return {
        usuario_id, lote_vacinacao_id, boi_id, boi_nome, boi_identificacao,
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
async function atualizarLote(id, usuarioId, campos, calcularProximaData) {
    const db = getDB();
    const lotes = db.collection("lotes_vacinacao");
    const aplicacoes = db.collection("aplicacoes_vacina");

    return executarTransacao(async session => {
        const filtro = { _id: id, usuario_id: usuarioId, ativo: { $ne: false } };
        const lote = await lotes.findOne(filtro, { session });
        if (!lote) return { erro: "Lote não encontrado.", status: 404 };

        const idsAtuais = new Set(lote.animais_ids.map(String));
        const idsEnviados = new Set(campos.animais_ids.map(String));
        if ([...idsAtuais].some(idAnimal => !idsEnviados.has(idAnimal))) {
            return { erro: "Os animais existentes devem permanecer vinculados ao lote.", status: 409 };
        }

        const doses = await aplicacoes.find({ usuario_id: usuarioId, lote_vacinacao_id: id }, { session })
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
        const animaisAtivos = precisamDeDose.length
            ? await boiDAO.buscarPorIds(precisamDeDose.map(dose => dose.boi_id), usuarioId, session)
            : [];

        for (const animal of animaisAtivos) {
            const dose = ultimasDoses.get(String(animal._id));
            const data = calcularProximaData(dose.data_aplicacao, campos.intervalo_dias);
            if (!data) return { erro: "O intervalo ultrapassa as datas disponíveis na agenda.", status: 400 };
            novasDoses.push(criarProximaDose(dose, data));
        }

        if (animaisAtivos.length) {
            await boiDAO.registrarVinculos(animaisAtivos.map(animal => animal._id), usuarioId, session);
        }
        await lotes.updateOne(filtro, { $set: campos, $inc: { revisao: 1 } }, { session });
        if (novasDoses.length) await aplicacoes.insertMany(novasDoses, { session });
        return { lote: { ...lote, ...campos } };
    });
}

// Encerra somente as doses pendentes na mesma transação que remove o animal.
async function cancelarPendenciasAnimal(boiId, usuarioId, session) {
    return getDB().collection("aplicacoes_vacina").updateMany(
        { boi_id: boiId, usuario_id: usuarioId, data_aplicacao: null, cancelada_em: null },
        { $set: { cancelada_em: new Date() } },
        { session }
    );
}

// Localiza uma dose dentro do histórico do usuário autenticado.
async function buscarAplicacao(id, usuarioId) {
    return getDB().collection("aplicacoes_vacina").findOne({ _id: id, usuario_id: usuarioId });
}

// Reagenda apenas uma dose que ainda está em aberto.
async function reagendarAplicacao(id, usuarioId, dataPrevista) {
    return getDB().collection("aplicacoes_vacina").findOneAndUpdate(
        { _id: id, usuario_id: usuarioId, data_aplicacao: null, cancelada_em: null },
        { $set: { data_prevista: dataPrevista } },
        { returnDocument: "after" }
    );
}

// Confirma a dose e grava a próxima, se houver, com a data calculada pelo controlador.
async function confirmarAplicacao(id, usuarioId, dataAplicacao, calcularProximaData) {
    const db = getDB();
    const aplicacoes = db.collection("aplicacoes_vacina");

    return executarTransacao(async session => {
        const filtro = { _id: id, usuario_id: usuarioId };
        const aplicacao = await aplicacoes.findOne(filtro, { session });
        if (!aplicacao) return null;

        if (aplicacao.data_aplicacao) {
            return { aplicacao, conflito: aplicacao.data_aplicacao !== dataAplicacao };
        }

        if (aplicacao.cancelada_em || !await boiDAO.buscarPorId(aplicacao.boi_id, usuarioId, session)) {
            return { cancelada: true };
        }

        // A edição do plano e a confirmação da dose escrevem no mesmo lote para serializar as duas ações.
        const lotes = db.collection("lotes_vacinacao");
        const filtroLote = { _id: aplicacao.lote_vacinacao_id, usuario_id: usuarioId };
        const lote = await lotes.findOne(filtroLote, { session });
        const filtroAnimal = {
            usuario_id: usuarioId,
            lote_vacinacao_id: aplicacao.lote_vacinacao_id,
            boi_id: aplicacao.boi_id
        };

        if (aplicacao.numero_dose > 1) {
            const anterior = await aplicacoes.findOne(
                { ...filtroAnimal, numero_dose: aplicacao.numero_dose - 1 },
                { session }
            );
            if (dataAplicacao < anterior.data_aplicacao) return { ordemInvalida: true };
        }

        const temProximaDose = lote.ativo !== false && aplicacao.numero_dose < lote.quantidade_doses;
        const proximaData = temProximaDose ? calcularProximaData(dataAplicacao, lote.intervalo_dias) : null;
        if (temProximaDose && !proximaData) return { proximaDataInvalida: true };

        await lotes.updateOne(filtroLote, { $inc: { revisao: 1 } }, { session });
        await aplicacoes.updateOne(filtro, { $set: { data_aplicacao: dataAplicacao } }, { session });

        if (temProximaDose) {
            await aplicacoes.insertOne(criarProximaDose(aplicacao, proximaData), { session });
        }

        return { aplicacao: { ...aplicacao, data_aplicacao: dataAplicacao } };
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
    cancelarPendenciasAnimal,
    buscarAplicacao,
    reagendarAplicacao,
    confirmarAplicacao
};
