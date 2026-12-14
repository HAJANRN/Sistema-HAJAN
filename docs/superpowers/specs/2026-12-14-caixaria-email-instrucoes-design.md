# Caixaria: e-mail pedindo as instruções fechadas

## Intenção
Depois de ler o relatório "Pedido Comercial", pedir à Friboi os PDFs das instruções, com um PDF
de controle anexado, sem montar nada à mão.

## Abordagens
| Abordagem | Situação |
|---|---|
| Copiar o texto e baixar o PDF; a resposta é feita no Gmail | **Escolhida**: nada a configurar |
| Criar o rascunho no Gmail por script | Descartada por ora: exige script na conta que envia |

## Decisões
- Na aba "Relatório de pedidos": lista de instruções CXS; vêm marcadas todas as Inst. Filiais sem pedido (com ou sem número de instrução), menos as que já tiveram o PDF recebido.
- Texto: saudação pela hora, "Prezado Leandro, por favor encaminhar os arquivos PDF das seguintes instruções:", uma linha "JBS - <instrução> (<sigla> - <Inst. Filial>)" por instrução, "Atenciosamente," e a assinatura.
- A assinatura é digitada na tela e guardada no navegador. Não entra no código (repositório público).
- PDF "Cargas solicitadas DD.MM.AAAA.pdf", paisagem: logo, título "Solicitação de instruções fechadas - HAJAN (FRIBOI)", um quadro por instrução e par de datas, colunas Entrega, Escala, Pedido JBS, Op., Cliente, Destino, Itens, Peso (kg), Valor, Situação.
