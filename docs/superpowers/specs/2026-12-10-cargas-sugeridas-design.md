# Cargas sugeridas: pedidos em MTZ + estoque

## Para quê

Todo dia chega por e-mail o PDF "PEDIDOS HAJAN DD.MM". Nele há pedidos ainda sem unidade
(Emp. Filial "28 - MTZ"). O estoque das unidades já entra sozinho no sistema. Falta cruzar os dois e
mostrar o que dá para virar carga, de qual unidade, e o que falta.

## Objetivos

- O PDF entra sozinho pelo e-mail, sem clique.
- A tela mostra, por data de embarque, as cargas possíveis e as faltas.
- O resultado pode ser copiado para pedir a alocação.

## Fora do escopo

- Não cria, altera nem aloca pedido no sistema ou no ERP. É sugestão.
- Não calcula rota nem frete.
- Não guarda o PDF nem dados de CNPJ, telefone ou endereço.

Seria um fracasso a tela prometer o mesmo quilo duas vezes, ou mostrar como certa uma carga de uma
data que a planilha de estoque ainda não alcança.

## Caminhos considerados

| Caminho | Troca |
|---|---|
| A. Enviar o PDF à mão na tela | Mais rápido de fazer, mas depende de alguém lembrar todo dia |
| **B. PDF pelo Gmail, como o estoque (escolhido)** | Mais um script no Gmail, e ninguém precisa clicar |

O envio manual do caminho A fica como reserva, para quando o e-mail atrasar.

## Entrada do PDF

- O próprio `scripts/apps-script/estoque-gmail.gs` (pedido do usuário) passa a buscar também o anexo
  `PEDIDOS HAJAN*.pdf`, a cada 10 minutos, do remetente `CONFIG.REMETENTE_PEDIDOS`; usa o mesmo
  `TOKEN`, deriva o endereço de `CONFIG.URL` e marca `HAJAN/pedidos-enviado`. Falha numa parte não
  impede a outra. Sem remetente preenchido, a parte dos pedidos não roda. Só lê os e-mails.
- `POST /api/pedidos-mtz/pdf`, com o mesmo token do estoque, antes do login. Sem token válido, recusa.
- Envio manual pela tela, com login.
- Guarda só o PDF mais novo (data de impressão). Um mais antigo não substitui.

## Leitura

Uma página por pedido: número, cliente, cidade, data de embarque e entrega, Emp. Filial, itens
(código, descrição, kg) e peso líquido.

- Entram os pedidos com Emp. Filial "28 - MTZ". Os com "-" aparecem à parte, como "sem filial".
- Se a soma dos itens não bater com o peso líquido, o pedido aparece como "conferir" e não entra em
  carga.
- Se nenhuma página for reconhecida, o arquivo é recusado.

## Como a carga é montada

1. Pedidos em ordem de data de embarque (o mais urgente pega o estoque primeiro).
2. Estoque da disponibilidade na data do embarque. Se a planilha não alcança a data, usa a última e
   marca a carga como **previsão**.
3. Cada quilo usado é descontado antes do próximo pedido.
4. Uma carga = uma unidade e uma temperatura (resfriado e congelado não se misturam).
5. Caminhão 16.000 kg, carreta 28.000 kg.
6. Só junta clientes da mesma região: Grande Natal (Natal, Parnamirim, Macaíba, Extremoz), Mossoró,
   Patos; as demais cidades ficam sozinhas.
7. Um pedido pode ser dividido entre cargas (são pedidos-mãe). O saldo aparece como falta.
8. Unidades que já aparecem em pedidos HAJAN vêm primeiro; as outras ficam em "outras unidades".

## Tela

Nova visão **Sugestões** dentro de Cargas, com o mesmo acesso de Cargas.

```
Pedidos de 09/12 08:38 · Estoque de 10/12 08:02
Embarque 10/12
  [Fecha caminhão]  DMT · resfriado · 16,0 t    Unifrigo (coxão mole)          Copiar
  [Incompleta]      SEN · congelado ·  7,6 t    fígado · faltam 8,4 t          Copiar
  Faltas: maminha 10,0 t
Embarque 20/12  (previsão)
  ...
```

Sem PDF ou sem estoque, a tela diz qual dos dois falta e como enviar.

## Partes

- `server/parsers/pedidosErp.js`: texto do PDF para pedidos (usa `pdf-parse`, já no projeto).
- `server/cargasSugeridas.js`: função pura (pedidos + estoque para cargas e faltas).
- `server/pedidosMtzBanco.js` e `pedidosMtzRoutes.js`.
- `src/screens/cargas/CargasSugeridas.tsx`.
- Testes de cada parte com dados inventados; nenhum PDF real no repositório.

## Decisões minhas, para conferir

Itens 5 a 8 de "Como a carga é montada" e o envio manual de reserva.
