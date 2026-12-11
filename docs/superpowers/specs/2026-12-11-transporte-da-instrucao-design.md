# Pedidos de caixaria puxam o transporte da instrução

## Para quê
O pedido de caixaria deve mostrar instrução filial, placa, transportadora e motorista assim que o
PDF de instrução chega, sem esperar nota ou faturamento. Vale para os pedidos já gerados (cujo PDF
o sistema tenha) e para os próximos.

## Regras (ditas pelo usuário)
- Só o transporte. Produtos, pesos e datas do pedido não mudam.
- Uma instrução filial e um motorista por pedido.
- Carreta tem no máximo duas placas; bitruck (até 18 t) só uma.

## Decisões de desenho
- Liga instrução e pedido só pelo número do pedido JBS ou pela Inst. Filial, nunca por datas.
- Fora das regras: nada é preenchido e o cartão mostra "conferir". Uma transportadora só por pedido.
- Ordem de prioridade: digitado à mão, depois nota/faturamento, depois instrução.
- Da mesma instrução vale o PDF mais novo.

## Caminhos considerados
| Caminho | Troca |
|---|---|
| **Terceira fonte no preenchimento automático que já existe (escolhido)** | Respeita edição manual e prioridade sem código novo na tela |
| Gravar direto no pedido ao chegar o PDF | O próximo recálculo apagaria o valor, ou ele ficaria preso como manual |

## Fora do escopo
Chegada dos PDFs (script do Gmail e variável na Railway): é configuração, em `docs/instrucoes-gmail.md`.
