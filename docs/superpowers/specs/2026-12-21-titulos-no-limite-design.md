# Títulos HAJAN em aberto ao lado do limite

## Intenção
O "Limite por cliente" do Emissor mostra o saldo da carteira de crédito (ou, sem ela, o disponível guardado na base). O usuário queria o limite calculado pela posição de títulos. Em 21/12 testei "limite − títulos" com a posição de 18/12 e o disponível guardado: só 5 de 41 grupos batem (calculado maior em 14, menor em 22), e nenhuma combinação de tipos de cobrança passa de 7. A posição só tem os títulos da HAJAN (representante 1677169) e o limite da JBS vale para o grupo inteiro, com caminhões divididos com outros representantes; não há crédito negativo na posição. Substituir o número seria liberar pedido acima do limite real.

## Decisão do usuário (opção 2)
Mostrar os dois números lado a lado, sem um substituir o outro.

## Metas
- Na linha do grupo, junto do saldo atual, aparece "títulos HAJAN em aberto R$ X" com a data da posição.
- Aviso quando os títulos HAJAN em aberto passam do limite do grupo, ou quando passam do disponível guardado em mais de 20% do limite? Minha escolha: só o primeiro (passam do limite), que é objetivo.
- Grupo sem título na posição: não mostra a segunda informação.

## Fora do escopo
Mudar o saldo, o limite, a importação do limite ou a da posição; calcular disponível; incluir títulos de outros representantes.

## Decisões
- Servidor: `titulosEmAbertoPorGrupo(db)` soma `saldo` (centavos → reais) de `abat_linhas` tipo `titulos` por `grupo`; devolve `{ posicaoEm, grupos }`; sem as tabelas, devolve vazio.
- `/api/emissor/base` ganha `titulosEmAberto: Record<grupo, number>` e `posicaoTitulos: string | null`.
- Tela: `PainelCredito` mostra "títulos HAJAN R$ X · posição dd/mm" na linha; aviso "Títulos HAJAN em aberto acima do limite" quando X > limite do grupo (limite da base, > 0).
