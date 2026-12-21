# Estoque disponível pelo Gmail

Todo dia de manhã chega por e-mail (de `liberato@friboi.com.br`) a planilha **Disponibilidade
Congelado DD-MM.xlsb**. Um script na conta Gmail da equipe envia essa planilha ao sistema, e o estoque
aparece na guia **Vendas → Disponível hoje**. O script só lê os e-mails: não apaga, não move, não responde.

## 1. No sistema (Railway)

1. Crie a variável **`FRIBOI_TOKEN_ESTOQUE`** com um texto aleatório de 32+ caracteres (guarde-o: o
   script usa o mesmo).
2. Faça o deploy (ou reinicie) para a variável valer. Sem ela, a rota do script responde "não encontrado".

## 2. No Gmail da equipe

1. Abra <https://script.google.com> com a conta que recebe a planilha → **Novo projeto**.
2. Cole o conteúdo de `scripts/apps-script/estoque-gmail.gs`.
3. No topo, preencha `CONFIG.URL` (endereço do sistema + `/api/estoque/planilha`) e `CONFIG.TOKEN` (o
   mesmo valor da variável). **Nunca coloque isso no GitHub.**
4. Escolha a função **`instalar`** e clique em **Executar**. Autorize o acesso ao Gmail e a serviços
   externos. Isso cria o gatilho de 10 em 10 minutos e já faz a primeira tentativa.
5. As conversas enviadas ganham o rótulo `HAJAN/estoque-enviado`. Se o sistema recusar a planilha, o
   script não marca e tenta de novo no próximo ciclo (veja **Execuções** no Apps Script).

Para desligar, execute a função `desinstalar`.

## Reserva manual

Se o e-mail atrasar, na guia Vendas use **Enviar planilha** e escolha o arquivo `.xlsb`.

## Observações

- O sistema lê a **base completa** que o Excel guarda dentro do arquivo (a mesma que ele usa quando você
  troca o filtro): todas as unidades, as datas (inclusive os próximos dias) e congelado/resfriado. Na
  guia Vendas dá para escolher **Unidade**, **Data da disponibilidade** e **Tipo**. Só entra o estoque do
  local `CB/CB-PROD`, como nas abas da planilha. Se o arquivo não tiver essa base (ou vier num formato
  que o sistema não reconheça), ele usa só o que a aba `DISPONIBILIDADE GERAL` mostra (uma unidade,
  congelado) e avisa no log do servidor.
- O sistema guarda as planilhas dos últimos 7 dias e mostra a mais recente; uma planilha mais antiga não
  substitui a atual.
- O envio aparece em **Sistema → Registro** como "estoque (script do Gmail)"; token errado aparece como
  "estoque (token inválido)". O conteúdo do arquivo não é guardado no registro.

## PDF de pedidos (Vendas → Sugestões de carga)

O mesmo script também envia o PDF **PEDIDOS HAJAN DD.MM.pdf**.

1. No Apps Script, troque o código antigo pelo novo `scripts/apps-script/estoque-gmail.gs`, mantendo os
   valores de `URL`, `TOKEN` e `REMETENTE` que você já usa.
2. Preencha `CONFIG.REMETENTE_PEDIDOS` com o e-mail de quem manda o PDF e salve. O gatilho continua o
   mesmo: não precisa rodar `instalar` de novo.
3. As conversas enviadas ganham o rótulo `HAJAN/pedidos-enviado`. O PDF pode chegar como resposta
   numa conversa antiga: o script confere mensagem por mensagem, não pelo rótulo.

Se o e-mail atrasar, use **Enviar PDF** em Vendas → Sugestões de carga.

## Tabela de preços da semana

> **Atualização (2026-12-21):** o próprio servidor busca no Gmail, a cada 10 minutos, a tabela de preços (anexo `TABELA*.xlsx`; para aceitar só um endereço, defina `FRIBOI_GMAIL_PRECOS_REMETENTE`). Não precisa instalar o script de preços. O estoque e o PDF dos pedidos continuam com os scripts. O estado aparece em **Usuários → Arquivos do e-mail**.

A tela **Montar mensagem** (guia Vendas) preenche o preço de cada produto com o **Preço Comercial** da
tabela da semana (`TABELA 03 a 07.11.xlsx`, aba `NE`). Ela chega por e-mail e entra sozinha, como o estoque.

1. No mesmo projeto do Apps Script, crie um segundo arquivo e cole o conteúdo de
   `scripts/apps-script/precos-gmail.gs`. Os nomes são diferentes dos do estoque, então os dois convivem.
2. Preencha `CONFIG_PRECOS`:
   - `URL`: o endereço do sistema + `/api/estoque/precos`;
   - `TOKEN`: o mesmo valor de `FRIBOI_TOKEN_ESTOQUE` já usado no estoque;
   - `REMETENTE`: o e-mail completo de quem envia a tabela.
3. Rode `instalarPrecos` uma vez e autorize. Ela cria um gatilho de 30 em 30 minutos.
4. O script marca a conversa com o rótulo `HAJAN/precos-enviado`. Para reenviar, tire o rótulo.

Se o e-mail não chegar, o botão **Enviar tabela** na tela Montar mensagem aceita o arquivo à mão.
O sistema guarda só a tabela mais recente; se a vigência já passou, a tela avisa.
