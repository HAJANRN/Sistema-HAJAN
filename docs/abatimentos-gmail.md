# Abatimentos direto do e-mail

> **Atualização (2026-12-21):** o próprio servidor busca no Gmail, a cada 10 minutos, as planilhas de AP´s, posição de títulos, RA e o relatório de faturamento (usa a mesma conta e a mesma senha de app do aviso de prorrogação). Não precisa instalar este script. O estado aparece em **Usuários → Arquivos do e-mail** (botão "Verificar agora"). O script continua aqui só como alternativa.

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

## Relatório de faturamento (conferência)
O mesmo script envia o anexo `FATURAMENTO HAJAN….xlsx` (rota `/api/abatimentos-gmail/faturamento`). O sistema
compara cada pedido faturado com os pedidos HAJAN já gerados e mostra o que não bate em Anomalias →
Conferência do faturamento, avisando a logística quando surgir divergência nova. Ele só avisa: não altera pedido.

- Procura pelo nome do anexo, sem assunto fixo. Se o remetente não for `friboi.com.br`, preencha `dominio`
  na linha `faturamento` de `ABAT_ARQUIVOS`.
- Problemas que procura: faturado sem pedido no sistema, Inst. Filial diferente, placa diferente e pedido
  espalhado por 3 ou mais Inst. Filiais com instruções diferentes.
- O relatório mais recente fica guardado (os 5 últimos) e pode ser baixado na própria tela.
- Depois de colar o script novo no Apps Script, rode `instalarAbatimentos` de novo (não precisa mudar o gatilho).
