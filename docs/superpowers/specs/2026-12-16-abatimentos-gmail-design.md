# Abatimentos: planilhas direto do e-mail

Pedido: "a gente pode pegar os arquivos do email direto". Aprovado em 16/12/2026.

## Abordagem
Apps Script na conta da equipe, como o do estoque (só lê o Gmail). Descartado: IMAP no servidor, que
exigiria guardar uma senha de app e ler anexos, coisa que o sistema hoje evita.

## Regras
- A cada 10 minutos, dois assuntos: "POSIÇÃO DE TÍTULO" (AP´s e posição) e "RAs agr. Assinatura".
- Anexo pelo nome exato; só `POSIÇÃO DE TÍTULO - HAJAN.xlsx` (posições de um cliente só e carteiras ficam de fora).
- Remetente: qualquer endereço do domínio da Friboi (continua valendo nas férias de alguém).
- `POST /api/abatimentos-gmail/:tipo`, token `FRIBOI_TOKEN_ESTOQUE`, data do e-mail em `x-email-data`.
- E-mail mais antigo que o que já está guardado (inclusive envio pela tela) é ignorado.
- Do e-mail, AP´s e RA sem nenhuma linha da HAJAN limpam o que estava (acabou o crédito ou a pendência);
  posição vazia é recusada. No envio pela tela nada muda: arquivo sem linha da HAJAN é recusado.
- O nome do anexo pode ganhar um complemento no fim (data, por exemplo).
- Endereços e senha ficam só no Google, nunca no repositório.
