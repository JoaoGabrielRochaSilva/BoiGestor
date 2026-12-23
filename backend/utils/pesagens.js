// Antes do registro manual, uma mudança de peso na ficha também contava como pesagem.
function pesoDaPesagem(registro) {
    if (registro.tipo_registro === "edicao") return null;
    const peso = Number(registro.dados_novos ? registro.dados_novos.peso : registro.peso);
    if (!Number.isFinite(peso) || peso <= 0) return null;

    const edicaoSemMudanca = registro.dados_novos &&
        Number(registro.dados_antigos?.peso) === peso && !registro.peso_corrigido_em;
    return edicaoSemMudanca ? null : peso;
}

module.exports = { pesoDaPesagem };
