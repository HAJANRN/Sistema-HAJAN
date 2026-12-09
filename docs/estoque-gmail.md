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
