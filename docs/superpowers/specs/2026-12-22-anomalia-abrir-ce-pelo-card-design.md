# Botão Anomalia do card abre a CE

Data: 2026-12-22 · Status: aprovado · Tamanho: mudança pequena

## Intenção
O botão Anomalia da entrega não termina em "motivo e fotos": ele leva a uma CE nova daquela entrega, e dela seguem as próximas etapas (RA, AP, desconto, boleto). Modelo de CE lido nos e-mails: CE 774/26.

## Como fica
1. Card → Anomalia → motivo + fotos → **Salvar e abrir CE**.
2. Salva como hoje (uma anomalia por NF de venda) e abre a ficha direto na parte da CE, já preenchida. **Voltar ao pedido** retorna à entrega.
3. Com mais de uma NF, o card mostra um **Abrir CE** por nota. Entrega já salva mostra **Abrir CE** sem salvar de novo.
4. O próximo número de CE vem sugerido e pode ser trocado. Só fica reservado quando é gravado. Número já usado em outra NF: aviso ao gravar, sem bloquear (minha escolha, porque pode haver CE com mais de uma nota).
5. Sem nota de venda, não há CE: o botão salva como hoje e diz o motivo.

## Texto da CE
Passa a ter, além do atual, nesta ordem do modelo:
- **At. Sr.:** editável, vem com o último usado.
- **Embarque:** planta e data da NF. **Carga:** veículo e quantidade de entregas.
- **Data da NF** ao lado do valor.
- **Motivo da devolução** (o motivo marcado) e **RACC**, editáveis.
- **Entrega:** "4ª entrega: NF … (cliente, cidade, código)".
- **Descrição do ocorrido:** texto livre, vem com a observação da entrega.
- **Revenda:** texto livre opcional; vazio não aparece (minha escolha).
- **Anexos:** NF de devolução, NF JBS, registro de pesagem e, se houver revenda, o recibo. Lista editável.

Campo sem dado fica "___", como hoje.

## Fora do escopo
- Enviar o e-mail pelo sistema (vocês copiam e enviam, como hoje).
- Mudar as etapas ou a leitura de e-mails.
- Tabela de revenda com cálculo.
- CE que não nasce de entrega (desconto de preço, refaturamento) continua pela tela de Anomalias.

## Abordagens consideradas
- **A. Abrir a ficha na parte da CE (escolhida):** usa a tela e as etapas que já existem; sai do pedido por um momento.
- B. Janela sobre o pedido: não sai do pedido, mas formulário e tabela ficam apertados.
- C. CE dentro do card: card enorme e etapas só na ficha.

## Fica para quem constrói
Nomes de colunas e rotas, como o card descobre as anomalias da entrega, o desenho dos campos novos na ficha.
