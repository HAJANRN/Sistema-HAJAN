# Anomalias — desenho (1ª versão: controle interno)

Data: 2026-12-07 · Status: aguardando aprovação

## Por quê

O manual de processos de anomalias (consultoria externa, jun/2026) organiza o trabalho em
WhatsApp, e-mail, Trello e planilha. Três dores a resolver, nesta ordem:

1. Saber quais anomalias estão paradas e em qual etapa.
2. Evitar que o cliente pague o boleto cheio antes do desconto (AP) chegar.
3. Controle de valores e tempo das anomalias (interno primeiro; cobrança da JBS/transportadora depois).

## Objetivos

- Substituir o quadro do Trello por uma tela ligada às notas do sistema.
- Registrar a data de cada etapa e mostrar há quanto tempo cada anomalia está parada.
- Alertar quando o título está perto de vencer sem boleto corrigido enviado.
- Painel com dinheiro parado, tempo médio por etapa e valor pedido × valor aprovado.

## Não-objetivos (1ª versão)

- Gerar o texto/e-mail da CE.
- Conferência de ICMS / preço de pauta da NF de devolução.
- Anexar fotos e vídeos (continuam no WhatsApp; a ficha tem campo de observação).
- Relatórios de cobrança por planta/rota/motorista (2ª versão — mas os campos já são gravados).
- Regras do FAQ do manual que estão sem resposta (dianteiro com buraco, trava de peso, sobra no
  carro, assinatura do romaneio) e o prazo de cancelamento de NF (manual diz 24h e 48h).

## Anti-objetivos

- Não pode virar trabalho extra: abrir uma anomalia a partir da NF tem de ser mais rápido que
  criar um cartão no Trello.
- Não inventar regra de negócio que o manual não define: prazos sem fonte ficam configuráveis.

## Abordagem escolhida

Módulo novo no padrão dos existentes (`server/anomalias.js` + rotas + tela React), tabela própria
no banco principal. A anomalia nasce de uma NF já importada (`notas_drive`: número, destinatário,
filial, valor, peso, placa), com preenchimento automático; NF não encontrada pode ser digitada.

Alternativas descartadas: continuar no Trello com etiquetas (não calcula prazo nem valor) e
planilha compartilhada (mesmos problemas, sem ligação com as notas).

## Dados de cada anomalia

- Origem: NF de venda (chave/número), cliente, filial/planta, placa, motorista, rota.
- Tipo: quebra de peso · troca/falta de peça · sobra de peso · sobra de peça · qualidade ·
  validade próxima · prorrogação de prazo.
- Valores: valor faturado, peso faturado, peso faltante → **% de quebra calculado**
  (`peso faltante × 100 ÷ total faturado`; abaixo de 1% aparece como "tolerado"),
  valor pedido na CE, valor aprovado na AP (diferença calculada).
- Números: CE, RA/RACC, AP.
- Título: **vencimento da última parcela**, digitado pela assistente a partir do JBoletos.
- Datas das etapas (gravadas ao avançar): aviso → CE enviada → RA recebida → AP recebida →
  desconto solicitado → boleto corrigido enviado → encerrada. Também "cancelada" com motivo.
- Observações livres e quem registrou.

## Prazos (configuráveis)

Do manual: CE até 24h após o aviso; RA ~24h após a CE; abatimento ~24h após pedir o desconto.
Sem fonte no manual (definir com a operação antes de ligar): RA → AP e AP → boleto. Alerta de
título: vencimento a 3 dias ou menos sem "boleto corrigido enviado" (número ajustável).

## Telas

- **Lista "Anomalias"**: filtro por etapa/tipo/cliente; colunas cliente, NF, tipo, valor, etapa,
  dias parada. Vermelho quando passou do prazo da etapa; selo de alerta de título.
- **Ficha**: dados acima, botão "avançar etapa" (grava data), campos de números/valores.
- **Painel**: R$ parado por etapa e por tipo, tempo médio por etapa, pedido × aprovado no mês.

## O que fica para quem construir

Layout exato, nomes de rota/arquivo, formato de exportação, testes no padrão do projeto.
