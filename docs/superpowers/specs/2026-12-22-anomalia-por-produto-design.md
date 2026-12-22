# Anomalia de NF: peso por produto

Objetivo: lançar a quebra uma vez, por produto, e o e-mail de CE sair preenchido.

- A tabela de produtos (faturado, faltante, preço) sai do bloco da CE e substitui os campos de peso em "Pesos e valores". Produtos vêm da entrega ou da nota.
- "Motivo Devolução" no e-mail é o tipo de anomalia.
- Saem da tela: valor pedido, valor aprovado, diferença, entrega, descrição do ocorrido, revenda. As linhas de entrega, ocorrido e revenda saem também do e-mail.
- Painel: o valor da anomalia é o total dos produtos (antigas: valor pedido ou faturado). Sem comparativo aprovado x pedido.
- Colunas antigas continuam no banco.

Abordagem única: duas tabelas (ou copiar de uma para outra) traria a digitação dobrada.
