const { ObjectId } = require("mongodb");
const { validarComposicao } = require("./cruzamentoService");
const { dataCivil } = require("./relatorioService");
const { dataCivilNoFuso } = require("../utils/pesagens");

function dataAteHoje(valor, fuso = "UTC") {
    if (!dataCivil(valor) || valor.startsWith("0000") || typeof fuso !== "string" || fuso.length > 80) return false;
    try {
        return valor <= dataCivilNoFuso(new Date(), fuso);
    } catch (erro) {
        if (erro instanceof RangeError) return false;
        throw erro;
    }
}

const camposExternos = ["nome", "ID", "raca", "fazenda", "registro", "central", "observacao"];

function validarExterno(valor, parcial = false) {
    if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
    const dados = {};
    for (const chave of camposExternos) {
        if (parcial && !Object.hasOwn(valor, chave)) continue;
        const texto = valor[chave] ?? "";
        if (typeof texto !== "string") return null;
        if (chave !== "raca" && texto.length > (chave === "observacao" ? 300 : 100)) return null;
        dados[chave] = texto.trim();
    }
    if (valor.composicao !== undefined) {
        const resultado = validarComposicao(valor.composicao);
        if (resultado.erro) return { erro: resultado.erro };
        dados.composicao = resultado.composicao;
        if (dados.composicao) dados.raca = dados.composicao.map(item => item.raca).join(" × ");
    }
    if (!dados.composicao && dados.raca?.length > 100) return null;
    if (!parcial && dados.raca && !dados.composicao) {
        return { erro: "Informe o percentual da raça ou deixe a raça do familiar em branco." };
    }
    return parcial || Object.values(dados).some(Boolean) ? dados : null;
}

// Omissão preserva a ficha antiga. null remove explicitamente o dado ou vínculo.
function validarGenealogia(corpo, campos) {
    const { sexo, nascimento, fuso = "UTC" } = corpo;
    if (corpo.composicao !== undefined && campos.composicao === undefined) {
        const resultado = validarComposicao(corpo.composicao);
        if (resultado.erro) return { erro: resultado.erro, campo: "composicao" };
        campos.composicao = resultado.composicao;
    }
    if (sexo !== undefined) {
        if (![null, "Macho", "Fêmea"].includes(sexo)) return { erro: "Selecione um sexo válido.", campo: "sexo" };
        campos.sexo = sexo;
    }
    if (nascimento !== undefined) {
        if (nascimento !== null && !dataAteHoje(nascimento, fuso)) {
            return { erro: "Informe uma data de nascimento válida até hoje.", campo: "nascimento" };
        }
        campos.nascimento = nascimento;
    }
    const classificacao = ["informada", "presumida", "confirmada"];
    const opcoes = { precisaoNascimento: ["conhecido", "estimado"], filiacaoPai: classificacao, filiacaoMae: classificacao };
    for (const [campo, valores] of Object.entries(opcoes)) {
        const valor = corpo[campo];
        if (valor === undefined) continue;
        if (valor !== null && !valores.includes(valor)) return { erro: "Selecione uma classificação válida.", campo };
        campos[campo] = valor;
    }
    for (const campo of ["paiId", "maeId"]) {
        const valor = corpo[campo];
        if (valor === undefined) continue;
        if (valor === null || (typeof valor === "string" && ObjectId.isValid(valor))) {
            campos[campo] = valor?.toLowerCase() ?? null;
        } else {
            const externo = validarExterno(valor);
            if (externo?.erro) return { erro: externo.erro, campo };
            if (!externo) return { erro: "Selecione um familiar ou informe algum dado do animal externo.", campo };
            campos[campo] = externo;
        }
    }
}

module.exports = { camposExternos, dataAteHoje, validarExterno, validarGenealogia };
