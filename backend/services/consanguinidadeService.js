// Método tabular de parentesco aditivo, usando a metade da matriz (coancestria).
// Ordena apenas a ascendência do par. Cada genitor precede suas crias.
function ordenar(paiId, maeId, indice) {
    const ordem = new Map();
    const ativos = new Set();
    const pilha = [paiId, maeId];
    while (pilha.length) {
        const id = pilha.at(-1);
        const animal = indice.get(id);
        if (!animal || ordem.has(id)) {
            pilha.pop();
        } else if (ativos.has(id)) {
            ordem.set(id, ordem.size);
            ativos.delete(id);
            pilha.pop();
        } else {
            ativos.add(id);
            for (const genitor of [animal.paiId, animal.maeId]) {
                if (ativos.has(genitor)) return null;
                if (indice.has(genitor)) pilha.push(genitor);
            }
        }
    }
    return ordem;
}

// F da cria = coancestria dos pais. Ancestrais sem filiação conhecida são tratados
// como fundadores não aparentados. A interface distingue falta de dados de F calculado.
function coeficiente(paiId, maeId, indice) {
    if (!indice.has(paiId) || !indice.has(maeId)) return null;
    const ordem = ordenar(paiId, maeId, indice);
    if (!ordem) return null;
    const valores = new Map();
    function par(a, b) {
        if (!ordem.has(a) || !ordem.has(b)) return null;
        if (ordem.get(a) < ordem.get(b)) [a, b] = [b, a];
        return { a, b, chave: ordem.get(a) + "/" + ordem.get(b) };
    }

    const alvo = par(paiId, maeId);
    const pilha = [alvo];
    while (pilha.length) {
        const { a, b, chave } = pilha.at(-1);
        const { paiId: pai, maeId: mae } = indice.get(a);
        const diagonal = a === b;
        const primeiro = par(pai, diagonal ? mae : b);
        const segundo = diagonal ? null : par(mae, b);
        const pendente = [primeiro, segundo].find(item => item && !valores.has(item.chave));
        if (pendente) {
            pilha.push(pendente);
            continue;
        }
        const x = valores.get(primeiro?.chave) ?? 0;
        const y = diagonal ? 1 : valores.get(segundo?.chave) ?? 0;
        valores.set(chave, (x + y) / 2);
        pilha.pop();
    }
    return valores.get(alvo.chave);
}

module.exports = { coeficiente };
