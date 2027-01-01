const express = require("express");
const router = express.Router();

const boiController = require("../controllers/boiController");
const arquivadosController = require("../controllers/arquivadosController");
const { exigirSessao } = require("../middlewares/sessao");

const geneticaController = require("../controllers/geneticaController");
const { executarAcao } = require("../middlewares/erros");

router.use(exigirSessao);
router.get("/arquivados", executarAcao(arquivadosController.listar));
router.get("/arquivados/:id", executarAcao(arquivadosController.consultar));
router.get("/arquivados/:id/impacto", executarAcao(arquivadosController.impacto));
router.delete("/arquivados/:id", executarAcao(arquivadosController.excluir));
router.post("/arquivados/impacto-lote", executarAcao(arquivadosController.impactoLote));
router.post("/arquivados/excluir-lote", executarAcao(arquivadosController.excluirLote));
router.post("/arquivados/analisar-lote", executarAcao(arquivadosController.analisar));
router.post("/arquivados/restaurar-lote", executarAcao(arquivadosController.restaurarLote));
router.post("/arquivados/:id/restaurar", executarAcao(arquivadosController.restaurar));
router.get("/racas", geneticaController.listarRacas);
router.get("/genealogia/desempenho", executarAcao(geneticaController.desempenho));
router.get("/genealogia/:id/composicao", executarAcao(geneticaController.composicao));
router.get("/cruzamento", executarAcao(geneticaController.simular));
router.post("/calculadora", executarAcao(geneticaController.calcular));
router.get("/genealogia", executarAcao(geneticaController.listar));
router.delete("/genealogia/:id", executarAcao(geneticaController.removerExterno));
router.delete("/:id/genealogia/:campo/:familiarId", executarAcao(geneticaController.desvincular));
router.patch("/:id/genealogia", executarAcao(geneticaController.atualizarGenetica));
router.put("/genealogia/:id", executarAcao(geneticaController.atualizarExterno));
router.get("/", boiController.listar);
router.post("/", boiController.cadastrar);
router.put("/:id", boiController.atualizar);
router.delete("/:id", boiController.remover);

module.exports = router;
