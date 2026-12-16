# Abatimentos: painel e pedido pronto

## Intenção
A JBS manda três planilhas sobre devoluções. A equipe pede por e-mail o abatimento do crédito (AP) num boleto do cliente.
O sistema deve mostrar onde há crédito parado e entregar o pedido pronto (e-mail e formulário), sem enviar nada sozinho.

## Objetivos
- Ver o que está parado: devolução sem RA, RA ou AP sem assinatura, AP sem boleto para abater.
- Montar o pedido: escolher as APs e o boleto, ver a conta, copiar o e-mail e baixar o formulário.
- Saber se o abatimento entrou, sem conferir boleto a boleto.

## Fora do escopo
Envio automático, leitura da resposta no Gmail, mudanças nas fichas de anomalia que já existem.

## Caminhos considerados
| Caminho | A favor | Contra |
|---|---|---|
| Só o painel | rápido | e-mail e formulário continuam à mão |
| **Painel e pedido pronto (escolhido)** | tira o trabalho repetitivo | maior |
| Uma ficha de anomalia por devolução | reaproveita etapas | muitas fichas, várias APs num boleto só |

## Planilhas
Aba nova "Abatimentos" dentro de Anomalias, com um envio por planilha. Cada envio substitui o anterior daquele tipo
e a tela mostra a data. Só ficam as linhas do representante HAJAN; o resto é descartado no servidor.

| Planilha | Usa |
|---|---|
| RA aguardando assinatura e XML sem processo (aba DADOS) | nota de devolução, nota de origem, cliente, valor, situação, dias, RA |
| APs disponíveis | título, saldo, nota de devolução e ocorrência, assinatura, lançamento, loja e grupo |
| Posição de títulos | título, nota, vencimento, parcela, quitado, saldo, tipo de cobrança, loja e grupo |

## Regras
- Grupo de clientes = "Terceiro Centralizador" das planilhas.
- Recebe abatimento: boleto bancário, ainda a vencer, com saldo maior que a soma das APs.
- Só AP assinada entra em pedido. Uma AP não entra em dois pedidos abertos.
- Um pedido tem um título e uma ou mais APs do mesmo grupo (pode ser de outra loja; a tela mostra a loja).
- O sistema já marca as APs assinadas e sugere o boleto, entre os que comportam o total: de preferência o da mesma nota
  da AP, na 3ª parcela se ainda não venceu; depois outra parcela a vencer da mesma nota; por fim o que vence primeiro.
  A pessoa troca à vontade.

## Pedido
- E-mail no formato atual: destinatário abatimentos da JBS, assunto "Abatimento NF JBS n Vcto data (cliente – Solicitação data)",
  cliente e CNPJ, valor, abatimento e novo valor. "Copiar mensagem" e "Abrir no Gmail"; o anexo é posto à mão.
- Destinatários, cópias e assinatura são digitados uma vez e ficam guardados. Nenhum endereço no código.
- CNPJ vem do cadastro de clientes (as planilhas não trazem); se não achar, a pessoa digita.
- Formulário em Excel (.xlsx), no desenho do exemplo aprovado, gerado pelo servidor.

## Situação
`a pedir` → `pedido` (ao copiar a mensagem ou marcar à mão) → `entrou no boleto`.
Entrou quando uma posição mais nova mostra, naquele título, o quitado maior pelo menos no valor pedido.
Se o título sumir da posição, a tela mostra `conferir`. Dá para marcar à mão e cancelar o pedido.

## Restrições
Repositório público: testes e exemplos só com dados fictícios. Arquivos novos; não engordar os que já passam de 800 linhas.

## A cargo de quem construir
Nomes de tabelas e rotas, leitura das planilhas por nome de coluna (avisando qual falta), layout da aba.

## Tela para quem não tem experiência com tecnologia (aprovado depois, 16/12/2026)

- Três abas: "Para pedir agora", "Aguardando" e "Ainda não dá" (com o motivo em palavras simples).
- Pedido em três passos, um por vez: conferir, baixar o formulário, enviar o e-mail.
- O pedido só é registrado no botão "Já enviei" (antes, copiar ou abrir o Gmail registrava).
- "Crédito de devolução" no lugar de AP; dados de envio preenchidos uma vez; cancelar pede confirmação.
- Envio manual de planilhas recolhido, com aviso quando estão velhas.
- Se os créditos não cabem num boleto só, a sugestão marca os que cabem.
