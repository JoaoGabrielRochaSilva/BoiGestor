// Antes do registro manual, uma mudança de peso na ficha também contava como pesagem.
function pesoDaPesagem(registro) {
    if (registro.pesagem_removida || registro.tipo_registro === "edicao") return null;
    const peso = Number(registro.dados_novos ? registro.dados_novos.peso : registro.peso);
    if (!Number.isFinite(peso) || peso <= 0) return null;

    const edicaoSemMudanca = registro.dados_novos &&
        Number(registro.dados_antigos?.peso) === peso && !registro.peso_corrigido_em;
    return edicaoSemMudanca ? null : peso;
}

function dataCivilNoFuso(instante, fuso) {
    const formatador = new Intl.DateTimeFormat("en-CA", {
        timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit"
    });
    const partes = Object.fromEntries(formatador.formatToParts(instante).map(({ type, value }) => [type, value]));
    return `${partes.year}-${partes.month}-${partes.day}`;
}

// Uma pesagem antiga pode compartilhar o registro com um lançamento de valor zero.
function temManejo(registro) {
    return [registro?.producao, registro?.alimentacao].some(valor => valor != null && valor !== "");
}

module.exports = { pesoDaPesagem, dataCivilNoFuso, temManejo };
