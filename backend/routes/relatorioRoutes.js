const express = require("express");
const controller = require("../controllers/relatorioController");
const lactacaoController = require("../controllers/lactacaoController");
const matrizController = require("../controllers/matrizController");
const { exigirSessao } = require("../middlewares/sessao");

const { executarAcao } = require("../middlewares/erros");

const router = express.Router();
router.use(exigirSessao);

router.get("/matrizes/opcoes", executarAcao(matrizController.opcoes));
router.get("/matrizes", executarAcao(matrizController.listar));
router.get("/matrizes/:id", executarAcao(matrizController.detalhe));
router.post("/matrizes/lotes", executarAcao(matrizController.cadastrarLote));
router.put("/matrizes/:id/lote", executarAcao(matrizController.vincularLote));
router.post("/matrizes/:id/eventos", executarAcao(matrizController.salvarEvento));
router.delete("/matrizes/:id/eventos/:eventoId", executarAcao(matrizController.salvarEvento));
router.put("/matrizes/:id/eventos/:eventoId", executarAcao(matrizController.salvarEvento));

router.put("/animais/:id/lactacao", executarAcao(lactacaoController.salvar));
router.get("/opcoes", executarAcao(controller.opcoes));
router.get("/metas", executarAcao(controller.metas));
router.get("/", executarAcao(controller.listar));
router.put("/animais/:id", executarAcao(controller.salvarPerfil));
router.put("/lotes", executarAcao(controller.salvarLote));
router.put("/registros", executarAcao(controller.salvarRegistro));

router.delete("/lotes/:id", executarAcao(controller.removerLote));
router.put("/registros/:id", executarAcao(controller.salvarRegistro));
router.delete("/registros/:id", executarAcao(controller.removerRegistro));

module.exports = router;
