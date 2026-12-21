# Itens das notas do Drive para o vínculo produto × nota (design curto)

## Problema
Na tela do pedido, cada produto deveria mostrar a nota fiscal dele. Enquanto a planilha de faturamento
não chega, as notas vêm só do Drive e aparecem em "Notas sem produto identificado"; o produto mostra
"Vínculo não identificado". O código do produto bate (DANFE 151 = pedido 151). O que falta é a lista de
itens: `comoNotaDoFaturamento` (`server/notasDaEntrega.js`) monta a nota sem `items`, e a tabela
`notas_drive` guarda só o peso total. `invoicesForProduct` (`src/types.ts`) compara por código e não
acha nada.

## Objetivo
Com as notas do Drive, o produto mostra as notas que têm o código dele. Se duas notas têm o mesmo
produto, o produto mostra as duas (decisão do usuário). O front não muda.

## Fora do escopo
- Ligar por nome ou por peso (continua proibido de propósito).
- Dividir a quantidade do produto entre as notas.
- Mexer no caminho da planilha de faturamento, que já traz `items`.

## Abordagens
1. **Guardar os itens no banco do Drive (escolhida).** Rápido na tela, funciona com o Drive fora do ar.
   Custo: coluna nova.
2. Ler o XML na hora de montar o pedido: lento e frágil.
3. Ligar por peso ou nome: erra com pesos parecidos; contraria a regra atual.

## Design
- `notas_drive` ganha a coluna `itens` (TEXT, JSON `[{codigo, quantidade}]`), pelo mesmo mecanismo de
  `COLUNAS_TRANSPORTE` em `prepararTabelas`. Esse mecanismo já limpa `META_DESDE` quando aparece coluna
  nova, então a próxima sincronização relê todas as notas e preenche as antigas sem ação manual.
- `sincronizarNotas` grava os itens que `lerXmlNota` já devolve (`itens[].codigo`, `itens[].quantidade`).
  Só entram itens com código e quantidade positiva; o código é gravado sem espaços.
- A consulta de notas (`driveNotas.js`, SELECT em ~L380) devolve `itens` já convertidos de JSON
  (JSON inválido ou vazio vira lista vazia, sem derrubar a consulta).
- `comoNotaDoFaturamento` passa a incluir `items: [{code, kg}]`, o formato de `BillingInvoiceItem`.
  Quantidade em unidade diferente de KG entra como está; o vínculo usa só o código.
- Nota sem XML ainda (só PDF) continua sem itens e continua em "sem produto identificado".

## Testes
- Unidade: `comoNotaDoFaturamento` devolve `items` a partir de `itens`; JSON inválido vira `[]`.
- Sincronização: XML com 2 itens grava os 2; migração de tabela antiga adiciona a coluna e limpa
  `META_DESDE`.
- Caso do print: duas notas com o código 151, o produto 151 mostra as duas.

## Decisões minhas (o usuário pode trocar)
- Formato JSON numa coluna só, em vez de tabela de itens: são poucos itens por nota e só se lê junto.
- Sem botão de releitura: a limpeza automática de `META_DESDE` basta.
