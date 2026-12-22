const express = require("express");

const router = express.Router();

const usuarioController = require("../controllers/usuarioController");
const { exigirSessao, exigirPropriaConta } = require("../middlewares/sessao");
const { limitarCadastro, limitarAlteracaoConta } = require("../middlewares/seguranca");

// Mantém o cadastro público de contas novas.
router.post("/", limitarCadastro, usuarioController.cadastrar);
router.use(exigirSessao);

// A lista e as operações por ID ficam limitadas ao perfil autenticado.
router.get("/", usuarioController.listar);
router.get("/:id", exigirPropriaConta, usuarioController.buscarPorId);
router.put("/:id", exigirPropriaConta, limitarAlteracaoConta, usuarioController.atualizar);
router.delete("/:id", exigirPropriaConta, limitarAlteracaoConta, usuarioController.remover);

module.exports = router;
