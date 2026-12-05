# Nomes legíveis no caminhão da Montagem PÇS

## Por quê

O caminhão da guia Montagem PÇS é usado no computador do escritório para definir a ordem das
entregas. Para isso é preciso ler, em sequência, quem é cada parada e onde fica. Hoje a largura
de cada bloco é proporcional ao peso. Uma loja leve vira uma fatia de cerca de 22px, e o nome
fica cortado ou some. Com 13 paradas ou mais, todos os nomes são escondidos.

## Objetivo

Ler o nome e a cidade de cada parada direto no caminhão, sem passar o mouse, com qualquer número
de paradas.

- **Fora do escopo:** mudar a lista de paradas que fica abaixo do caminhão; mudar o medidor de
  ocupação.
- **Seria um fracasso:** os nomes ficarem legíveis mas o arrastar quebrar, ou a página inteira
  ficar mais larga que a tela.

## Caminhos considerados

- **A. Blocos legíveis, peso como detalhe (escolhido).** Cada bloco tem uma largura mínima de
  leitura. O peso ainda alarga os blocos pesados. O baú rola para os lados quando não cabe.
- **B.** Caminhão só para o peso, com uma fileira de cartões iguais embaixo para a ordem.
  Duplica a informação e ocupa mais altura.
- **C.** Manter os blocos e mostrar os detalhes ao passar o mouse. Barato, mas ainda é preciso
  procurar bloco por bloco.

## Desenho

- **Largura do bloco:**
  - piso de cerca de 120px;
  - acima disso, o peso divide o espaço que sobra (flex-grow pelo peso, em vez do flex-basis em
    % de hoje);
  - parada sem peso: o piso, com a listra de hoje.
- **Conteúdo do bloco:**
  - o número;
  - o nome curto (`nomesCurtos`, como hoje), com letra de cerca de 12,5px, negrito, em até
    2 linhas;
  - a cidade em 1 linha, com reticências se não couber;
  - os kg.
  - O título e o aria-label continuam com o nome completo.
- **Muitas paradas:**
  - o baú ganha rolagem horizontal, e as rodas e a cabine ficam fixas;
  - deixa de existir a regra que esconde os nomes a partir da 13ª parada.
- **"Livre X kg":** continua no fim do baú, também com uma largura mínima pequena.
- **Arrastar:**
  - continua igual: o eixo x e o mesmo seletor;
  - ao arrastar perto das bordas do baú, ele rola sozinho, como a lista já faz no eixo y.
- **Celular:** fica fora do foco (o uso é no escritório). Na largura de celular continua só o
  número, com rolagem horizontal, e a página não pode passar de 375px.

## Fica a critério de quem implementa

- O piso exato (110–130px) e os tamanhos de fonte, conferidos no navegador com nomes reais
  longos.
- Se a rolagem automática do baú durante o arraste exigir mudar `iniciarArraste`, estender a
  lógica de rolagem que já existe para o eixo x.

## Verificação

- O teste existente de `arrastarParada` continua passando, junto com `tsc`, o build e
  `npm test`.
- No navegador:
  - uma carga com 5 paradas e uma com 15 ou mais, com pesos bem diferentes;
  - os nomes legíveis;
  - arrastar e as setas do teclado funcionando, inclusive com rolagem;
  - em 375px, a página não alarga.
