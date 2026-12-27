# Revisão da aba Genética

## Onde editar cada dado

- **Animais → Cadastrar Animal / Editar Animal** reúne a ficha completa, incluindo nome, ID, tipo, peso, raça, sexo, nascimento, filiação, procedência e desmama.
- **Genética → Genealogia → Editar genética** permite alterar raça, percentuais, sexo, data e precisão do nascimento, pai, mãe e classificação de cada vínculo. Nome e ID identificam o animal em leitura. A API rejeita alterações de manejo nessa rota.
- **Genética → Genealogia → Editar familiar externo** mantém os dados compartilhados daquele antepassado. Um familiar externo fica fora da contagem do rebanho e dos lançamentos de manejo.

Cada ficha usa a mesma lista de raças fornecida pela API. Ao escolher uma raça, informe um percentual maior que zero e de até 100%, com no máximo quatro casas decimais. Use **Outra raça** para incluir outros componentes. Não é possível repetir uma raça na mesma composição. Se a soma for menor que 100%, a parcela restante fica desconhecida.

Quando os percentuais forem desconhecidos, escolha **Não informada · estimar pelos pais**. A estimativa usa os antepassados conhecidos. Para familiares externos, a raça pode ficar em branco. Fichas antigas podem manter a identificação original, sem presumir pureza.

## Conferência das sugestões

| Sugestão | Situação na aplicação |
|---|---|
| Árvore navegável, gerações e descendentes | Mostra pais, permite ocultar ou mostrar avós e navegar pelos cartões. Filhos, netos e gerações seguintes ficam agrupados. Para subir além dos avós, selecione um antepassado. |
| Cartão do animal | Exibe nome, identificação, raça, sexo, data de nascimento e idade quando disponíveis. A idade em curso aparece para animais ativos. A composição detalhada fica abaixo da árvore do animal selecionado. O cartão central abre a ficha completa em modo de consulta. A foto ficou para uma etapa futura. |
| Busca por nome ou brinco | A consulta da árvore tem busca por nome ou ID. A escolha de cada familiar tem busca por nome ou brinco e uma lista por origem. Digitar na busca preserva o vínculo atual até a escolha de outro familiar. |
| Pai e mãe opcionais | Cada lado aceita animal cadastrado, familiar externo reutilizável ou vínculo desconhecido. É possível completar os dados depois. |
| Familiares externos | Aceita dados parciais de nome, ID, raça, composição, fazenda, registro, central de sêmen e observações. Na edição de um externo, informe o nascimento e vincule seus próprios pais, já cadastrados ou novos. Os externos aparecem na árvore e ficam fora das estatísticas de crias do rebanho. |
| Integridade dos vínculos | O servidor verifica conta, referências circulares, papéis incompatíveis e ordem de nascimento. Eventos reprodutivos devem ocorrer após o nascimento da matriz e do reprodutor ou doador, quando houver data informada. Os seletores excluem o próprio animal e os descendentes. |
| Histórico após a saída | Ao remover um animal, selecione venda, morte ou outra saída. A ficha arquivada preserva os vínculos e os dados na Genética, inclusive quando ainda não há parentes vinculados. |
| Origem, precisão da data e filiação | O sistema distingue rebanho, externo e arquivado. A ficha de manejo aceita nascido na propriedade ou adquirido. O nascimento pode ser conhecido ou estimado. Cada vínculo tem classificação independente, informada, presumida ou confirmada. A classificação é declarada pelo usuário. Registros antigos podem ficar sem classificação. |
| Cadastro pelo parto | O atalho preenche a mãe, a data e a procedência. Se houver um único evento de cobertura ou inseminação no ciclo com reprodutor identificado, o produtor pode usá-lo como pai presumido. A prévia racial acompanha a seleção dos pais antes de salvar. A conferência das crias conta animais ativos e arquivados com a mesma mãe e data de nascimento do parto. Não há um vínculo permanente ao evento. |
| Composição e calculadora | Lista predefinida de raças, percentuais, parcelas desconhecidas, cálculo pelo pedigree e calculadora manual. |
| Simulação e cobertura | O simulador consulta o par e abre a cobertura para reprodutor e matriz elegíveis. Para inseminações, é possível selecionar um reprodutor do rebanho, escolher um doador externo ou cadastrar um novo no evento. Um doador novo começa sem genealogia. A simulação com um externo e uma matriz elegível abre a inseminação. |
| Parentesco e consanguinidade | Avalia linha direta, irmãos, meio-irmãos e antepassados comuns. Exige confirmação na cobertura e na inseminação quando há parentesco identificado. Com lacunas nas três primeiras gerações e sem vínculo conhecido, indica dados insuficientes. O coeficiente aparece na consulta e na simulação. |
| Comparação de reprodutores e matrizes | Lista crias diretas, sexo, médias e tamanho das amostras. Mostra partos, último parto e intervalo médio, com filtro de ano. As comparações são descritivas. |
| Pesagens | Usa peso na data do nascimento e ganho médio diário entre a primeira e a última pesagem em dias distintos. Aos 205 dias, usa peso observado ou interpolado entre duas pesagens a até 30 dias de cada lado. Nascimentos estimados ficam fora dos indicadores ao nascer e aos 205 dias. A data e o peso da desmama real ficam na ficha, sem alterar a série de pesagens. A comparação traz a média e a amostra de desmama em separado. |
| Evolução racial | Compara grupos por ano de nascimento. Não reconstrói o estoque histórico em cada ano. |
| Relatórios em PDF | A genealogia e o comparativo oferecem impressão com opção de salvar em PDF pelo navegador. |

## Pontos para testar

1. Escolha uma raça e tente salvar sem percentual, com zero e com mais de 100%. Confira as mensagens e, em seguida, teste a opção de estimar pelos pais.
2. Edite uma ficha com duas raças e percentuais. Confira o resumo na tabela e as proporções na árvore.
3. Em **Editar genética**, altere apenas um dos pais. Confira que o outro vínculo, a identificação, a finalidade, o peso e o histórico de pesagens permanecem iguais.
4. Cadastre um familiar externo apenas com o nome. Reutilize-o em outra cria e confira seus descendentes.
5. Teste um par aparentado e outro com histórico incompleto. Confira os alertas antes de registrar a cobertura ou a inseminação.
6. Registre uma inseminação com novo doador. Na Genética, complete a composição e os pais desse doador. Registre o parto e confira a prévia racial antes e depois de aceitar o pai sugerido.
7. Informe uma desmama em **Animais**, confira a média e os detalhes em **Genética → Desempenho** e confirme que a última pesagem permaneceu igual.
8. Registre uma venda e consulte a ficha pelo cartão central. Confira o motivo, os familiares e a desmama. A ficha arquivada fica disponível apenas para consulta.

## Conferência com a massa de teste de 26/12/2026

Os resultados abaixo correspondem à carga inicial. Teste as consultas antes de alterar as fichas. Para repetir o período de 30 dias dos relatórios, selecione de 27/11/2026 até 26/12/2026. Os indicadores do painel e os prazos de vacinação mudam com o dia da consulta.

| Onde testar | Seleção | Resultado esperado |
|---|---|---|
| Genética → Genealogia | Bento #402 | Pai Bronze #102 e mãe Aurora #201. Estimativa de 50% Angus e 50% Nelore. |
| Genética → Genealogia | Manga #411 e Pampa #412 | Manga tem data estimada e 40% de composição conhecida. Pampa tem pais desconhecidos. |
| Genética → Genealogia | Vento #491, Sereno #492 e Coral #493 | Fichas arquivadas por venda, morte e outra saída, respectivamente. |
| Genética → Simular cruzamento | Atlas #101 e Duna #204 | Pai e filha, F esperado de 25%. A cobertura exige confirmação de parentesco. |
| Genética → Simular cruzamento | Eclipse #103 e Canela #203 | Meio-irmãos, F esperado de 12,5%. |
| Genética → Simular cruzamento | Atlas #101 e Aurora #201 | Três gerações preenchidas, sem parentesco identificado, F de 0% pelos dados disponíveis. |
| Genética → Simular cruzamento | Eclipse #103 e Gaia #207 | Histórico incompleto, sem coeficiente conclusivo. |
| Genética → Desempenho | Bronze #102, todos os anos | Sete crias. Média da desmama de 192,6 kg em cinco crias. Peso médio aos 205 dias de aproximadamente 202,82 kg em sete crias. |
| Relatórios → Matrizes | Canela #203 | Dois partos com crias já registradas, incluindo Vento, que foi vendido. |
| Relatórios → Matrizes | Mel #303 | Parto com uma cria por cadastrar. Abra o cadastro e selecione Orion, doador externo sugerido pela inseminação. A prévia deve indicar 50% Gir e 50% Holandês. Feche sem salvar para repetir o teste. |
| Relatórios | Engorda, leite e reprodutores | 12 animais de engorda, 4 leiteiras e 3 reprodutores. O relatório de matrizes acompanha 7 matrizes e 3 das leiteiras. |
| Vacinação | Catálogo, lotes e controle | 4 vacinas fictícias em 6 lotes. Na data da carga há 22 aplicações em dia, 9 pendentes, 3 para o dia, 4 atrasadas e 3 canceladas por saída. As canceladas ficam fora do resumo das doses em aberto. |

As vacinas, os prazos e os intervalos são fictícios e servem exclusivamente para testar o sistema.
