const express = require("express");
const controller = require("../controllers/relatorioController");
const matrizController = require("../controllers/matrizController");
const { exigirSessao } = require("../middlewares/sessao");

const router = express.Router();
router.use(exigirSessao);

const executar = (acao) => (req, res, next) => acao(req, res).catch(next);

router.get("/matrizes/opcoes", executar(matrizController.opcoes));
router.get("/matrizes", executar(matrizController.listar));
router.get("/matrizes/:id", executar(matrizController.detalhe));
router.post("/matrizes/lotes", executar(matrizController.cadastrarLote));
router.put("/matrizes/:id/lote", executar(matrizController.vincularLote));
router.post("/matrizes/:id/eventos", executar(matrizController.salvarEvento));
router.put("/matrizes/:id/eventos/:eventoId", executar(matrizController.salvarEvento));

router.get("/opcoes", executar(controller.opcoes));
router.get("/metas", executar(controller.metas));
router.get("/", executar(controller.listar));
router.put("/animais/:id", executar(controller.salvarPerfil));
router.put("/lotes", executar(controller.salvarLote));
router.put("/registros", executar(controller.salvarRegistro));

module.exports = router;
