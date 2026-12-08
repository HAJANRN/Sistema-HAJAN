# E-mails de cada unidade a partir do Gmail

O script `scripts/apps-script/emails-das-unidades.gs` lê o Gmail da equipe e cria uma planilha no
Drive com os endereços encontrados e a unidade que cada um parece ser. Você confere e copia para
**Cadastros → Unidade / planta → E-mails**. Ele não apaga, não responde e não envia e-mail.

## Como rodar
1. Entre em <https://script.google.com> com a **conta da equipe** e clique em **Novo projeto**.
2. Apague o conteúdo e cole o script.
3. Em `CONFIG`, no topo, preencha:
   - `DOMINIOS`: o que vem depois do `@` nos e-mails das unidades;
   - `UNIDADES`: pares `['SIGLA', 'NOME']`;
   - `IGNORAR`: endereços da própria equipe (opcional).
4. Salve, escolha a função `levantarEmails` e clique em **Executar**. Autorize com a conta da equipe.
5. O registro da execução mostra o link da planilha **HAJAN - e-mails das unidades**.

## Como conferir
- Aba **Por unidade**: o que copiar para o cadastro, uma linha por unidade.
- Aba **Todos os endereços**: inclui os que ficaram sem unidade e mostra como cada um foi
  identificado. "Pelo endereço" é o mais confiável. Confira os "pelo nome do contato" (pode ser
  um sobrenome) e os "pelo assunto".
- Unidades com o mesmo nome (como Campo Grande) só são separadas pela sigla.

Os endereços ficam só na planilha e no banco do sistema, nunca no GitHub.
