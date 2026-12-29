const express = require("express");
const { executarAcao } = require("../middlewares/erros");
const router = express.Router();

const historicoController = require("../controllers/historicoController");
const { exigirSessao } = require("../middlewares/sessao");

router.use(exigirSessao);

// Lista o histórico de um animal específico.
router.get("/:boi_id", historicoController.listarPorBoi);

// Cadastra um registro manual no histórico.
router.post("/", historicoController.cadastrar);

router.put("/:boi_id/:id", executarAcao(historicoController.alterarPesagem));
router.delete("/:boi_id/:id", executarAcao(historicoController.alterarPesagem));

module.exports = router;
