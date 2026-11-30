/**
 * Repassador do /api (caminho rápido do plano de migração).
 *
 * O Firebase Hosting só repassa chamadas para Cloud Functions/Cloud Run. Esta função recebe o
 * /api de sistema-hajan.web.app e o encaminha ao servidor do escritório, exposto por um túnel
 * seguro com endereço fixo (API_ORIGEM, ex.: https://pc-escritorio.tailnet.ts.net). Os dados
 * continuam no PC; aqui não há banco nem arquivo.
 *
 * Atrás do Hosting só o cookie `__session` chega até aqui: é o cookie do login pelo Firebase
 * (FRIBOI_AUTH=firebase no servidor). Quando o PC não responde, devolve 503 em JSON, e o app mostra
 * o aviso de servidor indisponível.
 */
import { onRequest } from 'firebase-functions/https';
import { defineString } from 'firebase-functions/params';

const API_ORIGEM = defineString('API_ORIGEM', {
  description: 'Endereço do servidor do escritório pelo túnel (https://…), sem barra no fim',
});

/** Cabeçalhos que não atravessam um repasse (são da conexão, não da mensagem). */
const DE_SALTO = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
]);
/** Cabeçalhos da resposta que o fetch já tratou (o corpo chega descompactado). */
const RESPOSTA_IGNORAR = new Set([...DE_SALTO, 'content-encoding']);

const TEMPO_MAXIMO_MS = 55_000;

export const api = onRequest(
  {
    region: 'southamerica-east1',
    timeoutSeconds: 60,
    memory: '256MiB',
    maxInstances: 3,
    invoker: 'public',
  },
  async (req, res) => {
    const origem = API_ORIGEM.value().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(origem)) {
      res.status(503).json({ error: 'servidor do sistema não configurado' });
      return;
    }

    const cabecalhos = {};
    for (const [nome, valor] of Object.entries(req.headers)) {
      if (DE_SALTO.has(nome) || valor === undefined) continue;
      cabecalhos[nome] = Array.isArray(valor) ? valor.join(', ') : valor;
    }
    // IP de quem acessou, para registro (o servidor do PC ainda usa o IP da conexão, que é o túnel)
    if (req.ip) cabecalhos['x-forwarded-for'] = req.ip;

    const temCorpo = !['GET', 'HEAD'].includes(req.method);
    let resposta;
    try {
      resposta = await fetch(`${origem}${req.originalUrl}`, {
        method: req.method,
        headers: cabecalhos,
        body: temCorpo ? req.rawBody : undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(TEMPO_MAXIMO_MS),
      });
    } catch {
      res.status(503).json({ error: 'o servidor do escritório não respondeu — tente de novo em instantes' });
      return;
    }

    res.status(resposta.status);
    resposta.headers.forEach((valor, nome) => {
      if (!RESPOSTA_IGNORAR.has(nome) && nome !== 'set-cookie') res.setHeader(nome, valor);
    });
    const cookies = resposta.headers.getSetCookie?.() ?? [];
    if (cookies.length) res.setHeader('set-cookie', cookies);
    res.end(Buffer.from(await resposta.arrayBuffer()));
  },
);
