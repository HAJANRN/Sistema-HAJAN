# Abatimentos: conferência dos feitos

## Intenção
A equipe quer ver todos os abatimentos pedidos e saber se cada desconto aconteceu.

## Fora do escopo
Importar posições antigas, exportar planilha, enviar ou responder e-mail.

## Caminhos considerados
| Caminho | A favor | Contra |
|---|---|---|
| Só a lista | rápido | a prova some quando o boleto sai da posição |
| **Lista e registro da prova (escolhido)** | a prova fica guardada | vale daqui para frente |
| Importar posições antigas | confere para trás | mais trabalho; depende de as planilhas existirem |

## Tela
Aba nova "Feitos" em Abatimentos. "Aguardando" passa a mostrar só o que está em aberto.

- Todos os pedidos não cancelados, do mais novo para o mais antigo.
- Busca por cliente ou nota, período pela data do pedido, quantidade e soma do que está filtrado.
- Colunas: cliente, nota, valor, data do pedido, JBS aceitou, saiu do boleto.
- Filtros: Confirmado no boleto · Só a JBS respondeu · Aguardando · Conferir.
- Sem textos explicativos na tela.

## Regras
- A cada posição de títulos recebida (por planilha ou e-mail), o pedido sem prova cujo boleto teve o quitado
  aumentado pelo menos no valor pedido ganha a prova: data e quitado. Vale também para o já marcado como feito.
  A prova não é apagada depois.
- A resposta "Abatimento acatado" passa a ser guardada com a data.
- "Confirmado no boleto": tem prova. "Só a JBS respondeu": feito sem prova. "Aguardando": sem resposta e o
  boleto ainda na posição. "Conferir": sem resposta, sem prova e o boleto saiu da posição.
- Ao publicar, a posição atual é conferida uma vez para os pedidos antigos.

## Limites
- Pedido antigo marcado como feito não tem a origem registrada: aparece como feito, sem data de resposta.
- Pedido sem número de boleto, ou registrado quando o desconto já estava na posição, fica sem prova.
- O quitado também sobe com pagamento parcial; a prova mostra que o boleto baixou no valor pedido ou mais.

## A cargo de quem construir
Nomes de campos, layout da tabela no celular, testes com dados fictícios (repositório público).

## Front-end e UX (pedido de quem usa)
- Quem usa não é de tecnologia: palavras simples, situação lida de relance (cor e texto, não só cor).
- Totais no topo, que também servem de filtro. Busca e período sempre visíveis.
- No celular cada pedido vira um cartão; nada de rolagem lateral.
- Estados de carregando, vazio, sem resultado e erro.
- Antes de dizer que está pronto: conferir por captura de tela, no computador e no celular.
