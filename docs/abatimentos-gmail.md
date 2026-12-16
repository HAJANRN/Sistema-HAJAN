# Abatimentos direto do e-mail

O script `scripts/apps-script/abatimentos-gmail.gs` manda ao sistema, a cada 10 minutos, as planilhas
de AP´s, posição de títulos da HAJAN e RA que chegam na conta da equipe. Ele só lê o Gmail.

## Instalação (uma vez)
1. Entre em script.google.com com a conta da equipe e crie um projeto novo, "Abatimentos HAJAN".
2. Apague o conteúdo do `Código.gs`, cole o arquivo `abatimentos-gmail.gs` inteiro e salve.
3. No topo, preencha `ABAT_CONFIG.URL` (endereço do sistema + `/api/abatimentos-gmail`) e
   `ABAT_CONFIG.TOKEN` (o mesmo valor do script de estoque). Não grave esses valores no GitHub.
4. Escolha a função `instalarAbatimentos`, clique em Executar e autorize o acesso ao Gmail.
5. Confira em Anomalias → Abatimentos a data de cada planilha.

## No dia a dia
- O envio pela tela continua valendo. Um e-mail mais antigo que ele é ignorado.
- Para desligar: execute `desinstalarAbatimentos`.
- Se uma planilha não entrar, o motivo aparece em "Execuções", no Apps Script.
