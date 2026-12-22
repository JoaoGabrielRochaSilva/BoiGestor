const cors = require("cors");
const helmet = require("helmet");
const { rateLimit } = require("express-rate-limit");
const { responderErro } = require("./erros");

const origemPublicada = "https://joaogabrielrochasilva.github.io";
const origemLocal = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;

function configurarSeguranca(app) {
    const noRender = process.env.RENDER === "true";
    const emProducao = noRender || process.env.NODE_ENV === "production";
    const origensPermitidas = new Set([origemPublicada]);

    for (const origem of (process.env.CORS_ORIGENS || "").split(",")) {
        if (origem.trim()) origensPermitidas.add(origem.trim());
    }

    // O Render acrescenta o IP do visitante ao final do X-Forwarded-For.
    if (noRender) app.set("trust proxy", 1);

    app.use(helmet({ strictTransportSecurity: emProducao }));
    app.use("/api", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        res.vary("Origin");

        const origem = req.get("Origin");
        if (origem && !origensPermitidas.has(origem) && (emProducao || !origemLocal.test(origem))) {
            return responderErro(res, 403, "Origem não autorizada a acessar a API.");
        }

        return next();
    });
    app.use("/api", cors({
        origin: true,
        methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"],
        allowedHeaders: ["Content-Type", "Authorization"],
        exposedHeaders: ["Retry-After"]
    }));
}

function limitarRequisicoes(limite, mensagem, opcoes = {}) {
    return rateLimit({
        windowMs: 15 * 60 * 1000,
        limit: limite,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        handler: (req, res) => responderErro(res, 429, mensagem),
        ...opcoes
    });
}

const limitarLogin = limitarRequisicoes(
    20,
    "Muitas tentativas de login. Aguarde alguns minutos e tente novamente.",
    { skipSuccessfulRequests: true }
);
const limitarCadastro = limitarRequisicoes(
    10,
    "Muitas tentativas de cadastro. Aguarde alguns minutos e tente novamente."
);
const limitarAlteracaoConta = limitarRequisicoes(
    12,
    "Muitas tentativas de alteração da conta. Aguarde alguns minutos e tente novamente."
);

module.exports = { configurarSeguranca, limitarLogin, limitarCadastro, limitarAlteracaoConta };
