const express = require("express");
const router = express.Router();

const authController = require("../controllers/authController");
const { limitarLogin } = require("../middlewares/seguranca");

router.post("/login", limitarLogin, authController.login);
router.post("/logout", authController.logout);

module.exports = router;
