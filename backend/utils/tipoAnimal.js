const tipos = new Map([
    ["engorda", "Engorda"],
    ["leiteira", "Leiteira"],
    ["reprodutor", "Reprodutor"],
    ["matriz", "Matriz"]
]);

function normalizarTipo(tipo) {
    return String(tipo ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").trim().toLowerCase();
}

function tipoDeCadastro(tipo) {
    return tipos.get(normalizarTipo(tipo)) ?? null;
}

function finalidadeAnimal(animal) {
    const tipo = normalizarTipo(animal.tipo);
    if (["engorda", "recria", "terminacao", "corte", "boi de corte"].includes(tipo)) return "engorda";
    if (["leite", "leiteira", "leiteiro", "vaca leiteira", "vaca de leite", "lactacao"].includes(tipo)) return "leite";
    if (["reprodutor", "touro reprodutor"].includes(tipo)) return "reprodutor";
    return null;
}

function acompanhaReproducao(animal) {
    return normalizarTipo(animal.tipo) === "matriz" ||
        (finalidadeAnimal(animal) === "leite" && animal.acompanhar_reproducao === true);
}

function sexoDoTipo(animal) {
    if (finalidadeAnimal(animal) === "reprodutor") return "Macho";
    if (acompanhaReproducao(animal) || finalidadeAnimal(animal) === "leite") return "Fêmea";
    return null;
}

module.exports = { tipoDeCadastro, finalidadeAnimal, acompanhaReproducao, sexoDoTipo };
