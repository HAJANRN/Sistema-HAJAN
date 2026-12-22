# Pedido aberto: um bloco por cliente

Pedido da JBS com o mesmo cliente em várias linhas aparecia repetido, com as notas "sem produto identificado".

## Decisão
- Um bloco por cliente (mesmo nome e cidade), na ordem da primeira entrega. ESC, "SEM DESTINO" e sem nome ficam soltos.
- Um status, agendamento, observação e lombador por cliente.
- Recusado e Anomalia deixam escolher o produto (ou todos); Entregue depois não desfaz a recusa.
- "Em rota" automático anda de cliente em cliente, no app e no servidor.
- Uma previsão de chegada por cliente; a rota visita o cliente uma vez só.
- Os dados continuam guardados por linha.

## Alternativa descartada
Juntar só linhas vizinhas: manteria o mesmo cliente repetido, que é a queixa.
