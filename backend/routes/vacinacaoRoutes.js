const express = require("express");
const vacinacaoController = require("../controllers/vacinacaoController");
const { exigirSessao } = require("../middlewares/sessao");

const router = express.Router();

router.use(exigirSessao);

// Mantém o formato de resposta da API caso o banco ou a transação falhe.
function tratarErros(controlador) {
    return async (req, res) => {
        try {
            return await controlador(req, res);
        } catch (error) {
            if (error.code === 11000) {
                return res.status(409).json({ success: false, message: "Este registro já existe. Atualize a aba e tente novamente." });
            }

            console.error("Erro na vacinação:", error);
            return res.status(500).json({ success: false, message: "Não foi possível concluir a operação de vacinação." });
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
    res.status(404).json({ success: false, message: "Esta operação não está disponível na API de vacinação." });
});

module.exports = router;
