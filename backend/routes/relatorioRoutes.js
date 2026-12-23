const express = require("express");
const controller = require("../controllers/relatorioController");
const { exigirSessao } = require("../middlewares/sessao");

const router = express.Router();
router.use(exigirSessao);

router.get("/opcoes", (req, res, next) => controller.opcoes(req, res).catch(next));
router.get("/metas", (req, res, next) => controller.metas(req, res).catch(next));
router.get("/", (req, res, next) => controller.listar(req, res).catch(next));
router.put("/animais/:id", (req, res, next) => controller.salvarPerfil(req, res).catch(next));
router.put("/lotes", (req, res, next) => controller.salvarLote(req, res).catch(next));
router.put("/registros", (req, res, next) => controller.salvarRegistro(req, res).catch(next));

module.exports = router;
