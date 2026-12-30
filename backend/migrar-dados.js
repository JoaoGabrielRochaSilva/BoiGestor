/*
    Importação manual do Supabase para o MongoDB. Execute uma única vez.
    SUPABASE_URL e SUPABASE_KEY identificam a origem. MONGODB_URI e DB_NAME definem o destino.
    A importação não é transacional. Após uma falha, confira os registros já inseridos
    antes de repetir o processo para evitar duplicações ou conflitos de unicidade.
*/

require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");
const { MongoClient } = require("mongodb");
const { ehHash, gerarHash } = require("./utils/senhas");
const { registrarFalha } = require("./middlewares/erros");

const mongoUri = process.env.MONGODB_URI;
const dbName = process.env.DB_NAME || "boiGestorDB";

async function migrar() {
    const mongoClient = new MongoClient(mongoUri);

    try {
        const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_KEY);
        console.log("Conectando no MongoDB Atlas...");
        await mongoClient.connect();
        const db = mongoClient.db(dbName);
        console.log("✅ Conectado no Mongo.");

        // Importe os usuários antes de converter os vínculos dos animais.
        console.log("\nBuscando usuários no Supabase...");
        const { data: usuariosSupabase, error: erroUsuarios } = await supabase
            .from("usuarios")
            .select("*");

        if (erroUsuarios) throw erroUsuarios;
        console.log(`Encontrados ${usuariosSupabase.length} usuário(s).`);

        // Os animais referenciam o novo identificador do usuário em formato de texto.
        const mapaIdsUsuarios = {};

        for (const usuarioAntigo of usuariosSupabase) {
            const { id: idAntigo, ...resto } = usuarioAntigo;
            if (!ehHash(resto.senha) && ["string", "number"].includes(typeof resto.senha)) {
                resto.senha = await gerarHash(resto.senha);
            }
            const resultado = await db.collection("usuarios").insertOne(resto);
            mapaIdsUsuarios[idAntigo] = resultado.insertedId.toString();
        }
        console.log(`✅ ${usuariosSupabase.length} usuário(s) inserido(s) no Mongo.`);

        console.log("\nBuscando bois no Supabase...");
        const { data: boisSupabase, error: erroBois } = await supabase
            .from("bois")
            .select("*");

        if (erroBois) throw erroBois;
        console.log(`Encontrados ${boisSupabase.length} boi(s).`);

        const boisConvertidos = boisSupabase.map((boiAntigo) => {
            const { id: idAntigo, usuario_id: usuarioIdAntigo, ...resto } = boiAntigo;
            return {
                ...resto,
                usuario_id: mapaIdsUsuarios[usuarioIdAntigo] || null,
            };
        });

        if (boisConvertidos.length > 0) {
            await db.collection("bois").insertMany(boisConvertidos);
        }
        console.log(`✅ ${boisConvertidos.length} boi(s) inserido(s) no Mongo.`);

        console.log("\n🎉 Migração concluída com sucesso!");
    } catch (erro) {
        registrarFalha("Erro durante a migração", erro);
        process.exitCode = 1;
    } finally {
        await mongoClient.close();
    }
}

migrar();
