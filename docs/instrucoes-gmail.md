# PDFs das instruções JBS chegando sozinhos do Gmail

O Leandro responde no Gmail da equipe com os PDFs das instruções fechadas. Um script na conta da
equipe salva esses PDFs numa pasta do Google Drive. O Sistema HAJAN lê a pasta e mostra, em
**Novo pedido → Instruções fechadas**, a etiqueta **"PDF chegou HH:MM"** com o botão **Carregar**.
Nenhum pedido é gerado sozinho: você confere e clica em "Gerar pedido" como hoje.

## O que o script faz e o que não faz
- Lê só as conversas que batem com estes três filtros: e-mail do remetente configurado, assunto
  com "instrução" e anexo PDF, dos últimos 14 dias.
- Salva os anexos PDF na pasta, com o nome `AAAA-MM-DD HHmm - <nome original>.pdf`.
- Põe o rótulo `HAJAN/instrucao-salva` na conversa.
- **Não** apaga, não move e não responde e-mail. O sistema não recebe senha do Gmail.

## Instalação (uma vez)

### 1. Pasta no Drive
1. No Google Drive da conta da equipe, crie uma pasta, por exemplo `Instruções JBS recebidas`.
2. Compartilhe essa pasta como **Leitor** com o e-mail da conta de serviço do sistema. É o mesmo
   e-mail usado nas notas fiscais. Ele aparece no sistema em `/api/notas/situacao`, no campo
   `contaServico`.
3. Abra a pasta e copie o id dela: o trecho do link depois de `/folders/`.

### 2. Script no Gmail
1. Entre em <https://script.google.com> com a **conta da equipe** e clique em **Novo projeto**.
2. Apague o conteúdo e cole o arquivo `scripts/apps-script/instrucoes-gmail.gs` deste repositório.
3. No topo, em `CONFIG`, preencha:
   - `PASTA_ID: 'id-da-pasta'`;
   - `REMETENTES: ['email-do-leandro@...']`.

   Isso fica só no Apps Script, nunca no GitHub.

   **Na primeira vez**, troque `DIAS: 14` por `DIAS: 60`: assim os pedidos que já existem também
   recebem o transporte. Depois da primeira rodada pode voltar para 14. Cada rodada pega no máximo
   100 conversas.
4. Salve, escolha a função **`instalar`** e clique em **Executar**.
5. O Google pede autorização: Gmail (ler) e Drive (criar arquivos). Autorize com a conta da equipe.
   O aviso "app não verificado" é normal para script próprio: clique em "Avançado" e depois em "Acessar".

### 3. Variável no Railway
No serviço do sistema no Railway, em **Variables**, crie a variável abaixo e deixe o Railway reiniciar:

- `FRIBOI_DRIVE_INSTRUCOES_PASTA` = id da pasta

As credenciais (`FRIBOI_DRIVE_CREDENCIAIS`) e o intervalo (`FRIBOI_DRIVE_INTERVALO_MIN`) são os
mesmos das notas fiscais.

### 4. Testar
1. Peça um PDF de instrução (ou responda a si mesmo de um remetente configurado).
2. Em até 10 minutos o PDF aparece na pasta.
3. Em **Instruções fechadas**, clique em **Procurar agora**: a instrução mostra "PDF chegou".
4. No log do Railway aparece `PDFs de instrução do Drive: 1 novo(s)`.

## No dia a dia
- O sistema procura PDFs novos sozinho, no mesmo intervalo das notas (15 min por padrão).
- Um PDF com várias instruções vira uma linha por instrução.
- Se o PDF for de uma instrução que ainda não está na lista, porque o relatório não foi
  importado, ele aparece em **"Recebidos sem instrução na lista"**.
- Um PDF que não dá para ler aparece como aviso vermelho, com o nome do arquivo.
- Se a mesma instrução chegar duas vezes (uma correção, por exemplo), vale o PDF mais novo.
- O sistema guarda os PDFs por 60 dias.

## Transporte nos pedidos de caixaria
- O pedido já gerado puxa da instrução a Inst. Filial, as placas, a transportadora e o motorista.
  Produtos, pesos e datas não mudam.
- A ligação é pelo número do pedido JBS (pedido gerado pela importação) ou pela Inst. Filial anotada no
  pedido. Pedido digitado sem nenhum dos dois não é preenchido.
- O que foi digitado à mão fica; a nota fiscal ou o faturamento, quando chegam, valem mais.
- O cartão mostra **Conferir** quando vem mais de uma Inst. Filial, transportadora ou motorista, ou
  placas demais (bitruck, até 18 t: uma; carreta: duas).
- Atualiza a cada leitura da pasta (15 min).

## Como desligar
- No Apps Script, rode a função **`desinstalar`**, que apaga o gatilho.
- No Railway, apague a variável `FRIBOI_DRIVE_INSTRUCOES_PASTA`.
