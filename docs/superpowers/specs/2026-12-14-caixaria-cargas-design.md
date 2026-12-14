# Caixaria: informações da instrução nas Cargas

## Intenção
O PDF usado na Caixaria já traz Inst. Filial, placa, motorista e transportadora. Ao gerar o
pedido, a carga criada deve recebê-los.

## Abordagens
| Abordagem | Situação |
|---|---|
| Entregar os dados ao mesmo mecanismo que já lê os PDFs de instrução (`transporte_instrucao`) | **Escolhida**: valem as regras que já existem |
| Gravar direto nas colunas da carga | Descartada: o preenchimento automático apagaria o valor, ou travaria o campo |

## Decisões
- Vale só para pedidos de caixaria gerados a partir de agora. Pedidos antigos e importados não mudam.
- O que foi digitado à mão na carga fica. Nota fiscal e faturamento valem mais que o PDF.
- Dados conflitantes (ex.: duas placas num bitruck) marcam a carga para conferir, sem preencher.
- Gerar de novo atualiza; excluir o pedido remove; renumerar leva junto.

## Fora do escopo
E-mail e visual (próximas mudanças).
