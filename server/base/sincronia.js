/**
 * Sincronia com o escritório quando o banco principal fica na nuvem (Railway).
 *
 * O servidor da nuvem não enxerga o S:. Um agente no PC do escritório
 * (scripts/sincronia-railway.mjs) usa estas rotas para:
 *  - enviar as planilhas/PDFs que chegam no S: para as pastas que o servidor já vigia
 *    (pedidos, PDFs Ped+, faturamento, carteira, crédito);
 *  - baixar todo dia uma cópia consistente do banco e os arquivos que o sistema gravou
 *    (relatórios de anomalia, PDFs emitidos, clones) para a pasta de backup no S:.
 *
 * Não usa o login das pessoas: cada chamada precisa do cabeçalho x-token-sincronia igual a
 * FRIBOI_TOKEN_SINCRONIA (32+ caracteres). Sem a variável, as rotas respondem 404, como se
 * não existissem. Nada aqui apaga arquivo: apagar no S: não apaga na nuvem.
 */
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { createGzip } from 'node:zlib';
import express from 'express';
import {
  ANEXO_ROOT,
  CARTEIRA_DIR,
  CLONES_DIR,
  CREDITO_JSON,
  DB_FILE,
  DATA_DIR,
  FATURAMENTO_DIRS,
  PDF_DIRS,
  PDF_LOCAL_DIR,
  XLSX_DIRS,
} from '../config.js';

export const MAX_ARQUIVO = 64 * 1024 * 1024;
const EXTENSOES_ENVIO = /\.(xlsx|xlsm|xls|pdf|json)$/i;

/**
 * Pastas que a sincronia conhece. `envio`: o agente pode gravar ali (só arquivos soltos, sem
 * subpastas, porque é assim que o importador lê). `backup`: o agente pode baixar (com subpastas).
 */
export function destinosPadrao() {
  return {
    pedidos: { pasta: XLSX_DIRS[0], envio: true },
    'pedidos-pdf': { pasta: PDF_LOCAL_DIR ?? PDF_DIRS[0], envio: true, backup: true },
    faturamento: { pasta: FATURAMENTO_DIRS[0], envio: true },
    carteira: { pasta: CARTEIRA_DIR, envio: true },
    credito: { pasta: path.dirname(CREDITO_JSON), envio: true, nomes: [path.basename(CREDITO_JSON)] },
    relatorios: { pasta: ANEXO_ROOT, backup: true },
    clones: { pasta: CLONES_DIR, backup: true },
    'anomalias-arquivos': { pasta: path.join(DATA_DIR, 'anomalias-arquivos'), backup: true },
  };
}

function tokenConfere(esperado, recebido) {
  if (typeof recebido !== 'string' || !recebido) return false;
  const a = Buffer.from(esperado);
  const b = Buffer.from(recebido);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nome de arquivo solto e inofensivo: sem pasta, sem "..", sem arquivo oculto/temporário. */
export function nomeSeguro(nome) {
  if (typeof nome !== 'string' || !nome || nome.length > 200) return null;
  if (nome !== path.basename(nome) || nome.includes('/') || nome.includes('\\')) return null;
  if (nome.startsWith('.') || nome.startsWith('~$') || /[\u0000-\u001f<>:"|?*]/.test(nome)) return null;
  return nome;
}

/** Caminho relativo (com subpastas) que não sai da pasta base. */
function dentro(base, relativo) {
  if (typeof relativo !== 'string' || !relativo || path.isAbsolute(relativo)) return null;
  const raiz = path.resolve(base);
  const alvo = path.resolve(raiz, relativo);
  return alvo.startsWith(raiz + path.sep) ? alvo : null;
}

/** Arquivos da pasta (recursivo quando pedido), com tamanho e mtime em ms. */
function listarArquivos(base, recursivo) {
  const saida = [];
  const visitar = (pasta, prefixo) => {
    let entradas;
    try {
      entradas = fs.readdirSync(pasta, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entrada of entradas) {
      const completo = path.join(pasta, entrada.name);
      const relativo = prefixo ? `${prefixo}/${entrada.name}` : entrada.name;
      if (entrada.isDirectory()) {
        if (recursivo) visitar(completo, relativo);
      } else if (entrada.isFile() && !entrada.name.endsWith('.sincronia-tmp')) {
        try {
          const stat = fs.statSync(completo);
          saida.push({ caminho: relativo, tamanho: stat.size, mtime: Math.floor(stat.mtimeMs) });
        } catch {
          // sumiu entre o readdir e o stat
        }
      }
    }
  };
  visitar(base, '');
  return saida;
}

/** Cópia consistente do banco (enxerga o WAL) num arquivo temporário; quem chama apaga. */
export function fotografarBanco(origem, pastaTemp = os.tmpdir()) {
  const destino = path.join(pastaTemp, `hajan-sincronia-${process.pid}-${Date.now()}.db`);
  const leitor = new DatabaseSync(origem, { readOnly: true });
  try {
    leitor.exec(`VACUUM INTO '${destino.replaceAll("'", "''")}'`);
  } finally {
    leitor.close();
  }
  return destino;
}

export function criarRouterSincronia({
  token = process.env.FRIBOI_TOKEN_SINCRONIA ?? '',
  destinos = destinosPadrao(),
  banco = DB_FILE,
  aoReceber = () => {},
} = {}) {
  const router = express.Router();
  const ativo = token.length >= 32;
  if (token && !ativo) console.warn('FRIBOI_TOKEN_SINCRONIA ignorado: precisa de 32+ caracteres');

  router.use((req, res, next) => {
    if (!ativo) return res.status(404).json({ error: 'não encontrado' });
    if (!tokenConfere(token, req.get('x-token-sincronia'))) {
      return res.status(401).json({ error: 'token de sincronia inválido' });
    }
    res.set('Cache-Control', 'no-store');
    return next();
  });

  const destino = (req, res, uso) => {
    const item = destinos[req.query.destino];
    if (!item || !item[uso] || !item.pasta) {
      res.status(400).json({ error: 'destino inválido' });
      return null;
    }
    return item;
  };

  router.get('/status', (req, res) => {
    let banco_bytes = null;
    try {
      banco_bytes = fs.statSync(banco).size;
    } catch {
      // sem banco
    }
    res.json({
      ok: true,
      agora: new Date().toISOString(),
      banco_bytes,
      destinos: Object.fromEntries(
        Object.entries(destinos).map(([nome, item]) => [nome, { envio: !!item.envio, backup: !!item.backup }]),
      ),
    });
  });

  /** O que já existe na pasta: o agente só envia/baixa o que mudou. */
  router.get('/manifesto', (req, res) => {
    const envio = destinos[req.query.destino]?.envio;
    const item = destino(req, res, envio ? 'envio' : 'backup');
    if (!item) return;
    res.json({ arquivos: listarArquivos(item.pasta, !envio) });
  });

  /** Grava um arquivo enviado pelo agente (escrita atômica, mantendo a data do original). */
  router.put(
    '/arquivo',
    express.raw({ type: () => true, limit: MAX_ARQUIVO }),
    (req, res) => {
      const item = destino(req, res, 'envio');
      if (!item) return;
      const nome = nomeSeguro(req.query.nome);
      if (!nome || !EXTENSOES_ENVIO.test(nome) || (item.nomes && !item.nomes.includes(nome))) {
        return res.status(400).json({ error: 'nome de arquivo não aceito' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'arquivo vazio' });
      }
      const mtime = Number(req.query.mtime);
      fs.mkdirSync(item.pasta, { recursive: true });
      const final = path.join(item.pasta, nome);
      const temporario = `${final}.${process.pid}.sincronia-tmp`;
      try {
        fs.writeFileSync(temporario, req.body);
        if (Number.isFinite(mtime) && mtime > 0) {
          const data = new Date(mtime);
          fs.utimesSync(temporario, data, data);
        }
        fs.renameSync(temporario, final);
      } catch (erro) {
        fs.rmSync(temporario, { force: true });
        throw erro;
      }
      const stat = fs.statSync(final);
      aoReceber(req.query.destino);
      return res.json({ caminho: nome, tamanho: stat.size, mtime: Math.floor(stat.mtimeMs) });
    },
  );

  /** Baixa um arquivo que o sistema gravou (para o backup no S:). */
  router.get('/arquivo', (req, res) => {
    const item = destino(req, res, 'backup');
    if (!item) return;
    const alvo = dentro(item.pasta, req.query.caminho);
    if (!alvo || !fs.existsSync(alvo) || !fs.statSync(alvo).isFile()) {
      return res.status(404).json({ error: 'arquivo não encontrado' });
    }
    res.set('x-mtime', String(Math.floor(fs.statSync(alvo).mtimeMs)));
    return res.sendFile(alvo);
  });

  /** Cópia consistente do banco inteiro, compactada (gzip). */
  router.get('/banco', async (req, res, next) => {
    let foto;
    try {
      foto = fotografarBanco(banco);
      const tamanho = fs.statSync(foto).size;
      res.set({
        'Content-Type': 'application/gzip',
        'Content-Disposition': 'attachment; filename="hajan.db.gz"',
        'x-banco-bytes': String(tamanho),
      });
      await pipeline(fs.createReadStream(foto), createGzip({ level: 6 }), res);
    } catch (erro) {
      if (!res.headersSent) next(erro);
      else res.destroy(erro);
    } finally {
      if (foto) fs.rmSync(foto, { force: true });
    }
  });

  return router;
}
