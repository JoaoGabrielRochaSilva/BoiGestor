/*
    Busca o perfil disponível para a sessão atual.
*/
async function buscarUsuarios() {
    try {
        const resposta = await requisitarComSessao("/usuarios");

        const resultado = await resposta.json();

        if (!resposta.ok) {
            console.error("Erro ao buscar usuários:", resultado.message);
            return [];
        }

        return Array.isArray(resultado) ? resultado : [];

    } catch (error) {
        console.error("Erro ao buscar usuários:", error);
        return [];
    }
}
