# Caixaria: visual "lista e detalhe"

## Intenção
Ver o dia inteiro sem rolar uma página de milhares de pixels, e achar o grupo sem lista suspensa.

## Abordagens
| Abordagem | Situação |
|---|---|
| A. Lista de grupos à esquerda, detalhe à direita, o resto em abas | **Escolhida** |
| B. Passo a passo | Descartada: mais cliques para quem usa todo dia |
| C. Quadro por situação | Descartada: detalhe só em janela à parte |

## Decisões
- Só a tela Caixaria muda; o Revisor de pedidos, que usa o mesmo componente, fica como está.
- Abas: "Grupos do relatório", "E-mail de instruções", "Instruções fechadas", "Digitar pedido".
- "Digitar pedido" reúne clonar, histórico do Emissor Local, dados gerais, entregas, limite e gerar.
- Grupos: resumo (grupos, sem pedido, com pedido, peso a gerar), um cartão por grupo com situação, unidade, datas, peso e placa; busca por unidade ou Inst. Filial.
- Detalhe: quadro das entregas, avisos e o botão "Abrir para conferir e gerar", que preenche a aba "Digitar pedido". Nada é gerado direto da lista.
- Grupo já gerado continua pedindo a confirmação "Gerar mesmo assim".
- Trocar de aba não perde o relatório lido nem o que foi digitado.
- Tela estreita: a lista fica em cima do detalhe.
- Sem biblioteca nova; cores e botões atuais.
