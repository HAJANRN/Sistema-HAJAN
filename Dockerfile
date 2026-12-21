# Sistema HAJAN (Acompanhamento + Emissor) em container — usado pelo Render.
# Os dados ficam no disco persistente montado em /data; as pastas do S: não existem aqui,
# então a importação automática das planilhas fica parada (os dados vêm do banco copiado).
FROM node:26-slim

ENV TZ=America/Sao_Paulo

WORKDIR /app

# NODE_ENV=production só depois do build: antes, o npm ci deixaria de instalar o typescript e o
# vite (dependências de desenvolvimento), e o "npm run build" pararia com "tsc: not found".
COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production \
    FRIBOI_TUNEL_TAILSCALE=off \
    FRIBOI_PROXY_CONFIAVEL=1 \
    FRIBOI_DATA_DIR=/data \
    FRIBOI_DB=/data/hajan.db \
    FRIBOI_ANEXO_ROOT=/data/relatorios \
    FRIBOI_PDF_LOCAL_DIR=/data/pedidos-pdf \
    FRIBOI_PDF_DIRS=/data/pedidos-pdf \
    FRIBOI_CLONES_DIR=/data/clones \
    FRIBOI_XLSX_DIRS=/data/import/pedidos \
    FRIBOI_FATURAMENTO_DIRS=/data/import/faturamento \
    FRIBOI_CARTEIRA_DIR=/data/import/carteira \
    FRIBOI_CREDITO_JSON=/data/import/decisao_credito.json \
    FRIBOI_BACKUP_DIR=/tmp/hajan-backups

EXPOSE 10000

CMD ["sh", "-c", "node docker/conferir.mjs && exec node server/index.js"]
