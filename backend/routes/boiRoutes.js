const express = require("express");
const router = express.Router();

const boiController = require("../controllers/boiController");
const { exigirSessao } = require("../middlewares/sessao");

router.use(exigirSessao);
router.get("/", boiController.listar);
router.post("/", boiController.cadastrar);
router.put("/:id", boiController.atualizar);
router.delete("/:id", boiController.remover);

module.exports = router;
