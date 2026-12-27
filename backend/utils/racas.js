// Fonte única para os seletores e para a validação das composições.
const racas = Object.freeze([
    "Angus", "Bonsmara", "Braford", "Brahman", "Brangus", "Canchim", "Caracu",
    "Charolês", "Chianina", "Devon", "Gir", "Girolando", "Guzerá", "Hereford",
    "Holandês", "Indubrasil", "Jersey", "Limousin", "Marchigiana", "Murray Grey",
    "Nelore", "Pardo-Suíço", "Piemontês", "Purunã", "Red Angus", "Santa Gertrudis",
    "Senepol", "Simental", "Sindi", "Tabapuã", "Wagyu"
]);

const naoInformada = "Não informada";

module.exports = { racas, naoInformada };
