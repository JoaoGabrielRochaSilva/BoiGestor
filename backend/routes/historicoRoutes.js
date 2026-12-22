const express = require("express");
const router = express.Router();

const historicoController = require("../controllers/historicoController");
const { exigirSessao } = require("../middlewares/sessao");

router.use(exigirSessao);

// Lista o histórico de um animal específico.
router.get("/:boi_id", historicoController.listarPorBoi);

// Cadastra um registro manual no histórico.
router.post("/", historicoController.cadastrar);

module.exports = router;
