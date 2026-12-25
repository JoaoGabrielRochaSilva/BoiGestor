const { ErroAplicacao } = require("../utils/ErroAplicacao");
const express = require("express");
const vacinacaoController = require("../controllers/vacinacaoController");
const { exigirSessao } = require("../middlewares/sessao");
const { responderErro, registrarFalha } = require("../middlewares/erros");

const router = express.Router();

router.use(exigirSessao);

// Mantém o formato de resposta da API caso o banco ou a transação falhe.
function tratarErros(controlador) {
    return async (req, res, next) => {
        try {
            return await controlador(req, res);
        } catch (error) {
            if (error instanceof ErroAplicacao) return next(error);
            if (error.code === 11000) {
                return responderErro(res, 409, "Este registro já existe. Atualize a aba e tente novamente.");
            }

            registrarFalha("Erro na vacinação:", error);
            return responderErro(res, 500, "Não foi possível concluir a operação de vacinação.");
        }
    };
}

router.get("/", tratarErros(vacinacaoController.listar));
router.post("/vacinas", tratarErros(vacinacaoController.cadastrarVacina));
router.patch("/vacinas/:id", tratarErros(vacinacaoController.atualizarVacina));
router.delete("/vacinas/:id", tratarErros(vacinacaoController.excluirVacina));
router.post("/lotes", tratarErros(vacinacaoController.cadastrarLote));
router.patch("/lotes/:id", tratarErros(vacinacaoController.atualizarLote));
router.delete("/lotes/:id", tratarErros(vacinacaoController.excluirLote));
router.patch("/aplicacoes/:id", tratarErros(vacinacaoController.atualizarAplicacao));

// Mantém os erros de rota no mesmo formato JSON dos erros dos formulários.
router.use((req, res) => {
    return responderErro(res, 404, "Esta operação não está disponível na API de vacinação.");
});

module.exports = router;
