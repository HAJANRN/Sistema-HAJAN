# Carne com osso: várias notas fiscais na mesma entrega

**Por quê:** no pedido 2668 o Traseiro Boi foi faturado à parte e virou uma "3ª entrega" para o mesmo
cliente. A JBS precisa entender que é uma parada só, com duas notas.

**Abordagens:** (A) só agrupar no PDF e no card; (B) separar a nota dentro da entrega no Novo pedido;
(C) separar já na montagem. Escolhida a **B**.

**Regra:** em pedido com PÇS, entregas com o mesmo cliente, destino e operação são uma entrega, e cada
uma é uma nota fiscal. ESC fica de fora. A gravação não muda: cada nota continua sendo uma entrega no
pedido; só a exibição agrupa.

- **Novo pedido:** bloco "Nª entrega · M notas"; em cada produto, o campo "Nota" (1, 2, …, Nova).
- **PDF:** "Nª entrega · M NOTAS FISCAIS", dados do cliente uma vez, uma tabela e um peso por nota,
  total da entrega; no rodapé, entregas e notas separadas. Sem nota repetida, o PDF não muda.
- **Cargas:** a linha do cliente diz "M notas"; o cartão conta "G entregas · N notas".
