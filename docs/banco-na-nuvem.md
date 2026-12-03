# Banco principal na nuvem (Railway) com backup diário no S:

O sistema roda no Railway, onde fica o banco que vale (`/data/hajan.db`). O servidor da
nuvem não enxerga o S:. Um agente no PC do escritório (`scripts/sincronia-railway.mjs`) liga os dois
lados.

| Sentido | O quê | Quando |
| --- | --- | --- |
| S: → nuvem | planilhas de pedido (CXS, PÇS, CHQ) e PDFs Ped+ dos últimos 30 dias, faturamento (pasta inteira), carteira | a cada 10 min |
| nuvem → S: | cópia do banco conferida (`banco/hajan-AAAA-MM-DD_HHMM.db.gz`) + relatórios, PDFs emitidos e clones (`arquivos/`) | todo dia |

- O agente só envia o que é novo ou mudou. Ele nunca apaga nada na nuvem, e o espelho no S: também nunca é apagado.
- Rotação dos bancos: ficam os últimos 30 dias e um por mês dos últimos 12 meses.
- Faturamento vai inteiro porque o servidor tira dos pedidos o faturamento de um arquivo que
  some da pasta. Pedido nunca é apagado quando a planilha some.

## Configuração (uma vez)

1. Gere um token aleatório (64 caracteres hex) num arquivo fora do repositório. Cole o mesmo valor
   na variável `FRIBOI_TOKEN_SINCRONIA` do serviço no Railway. Sem a variável, as rotas
   `/api/sincronia/*` respondem 404.
2. Crie o `config.json` do agente, também fora do repositório:

   ```json
   {
     "url": "https://<servico>.up.railway.app",
     "tokenArquivo": "C:\\caminho\\token-sincronia.txt",
     "backupDir": "S:\\FRIBOI\\Backup Sistema HAJAN",
     "diasPedidos": 30
   }
   ```

3. Agende as duas tarefas no Windows:
   - `node scripts\sincronia-railway.mjs enviar --config <config.json>`, a cada 10 min;
   - `node scripts\sincronia-railway.mjs backup --config <config.json>`, uma vez por dia.

   O registro de cada execução fica em `<backupDir>\sincronia.log`.

## Recuperar

1. Descompacte o `.db.gz` escolhido. Por exemplo, com `node -e` usando `zlib.gunzipSync`, ou com o 7-Zip.
2. Suba o arquivo pelo modo de carga do container (`docker/conferir.mjs`): mova o `/data/hajan.db*`
   atual para `/data/backups/`, defina `FRIBOI_TOKEN_CARGA` e reinicie o serviço. Depois faça o `POST /carga/banco`
   e apague a variável.
3. Arquivos (relatórios, PDFs, clones) estão em `arquivos\` com a mesma estrutura de pastas da nuvem.
