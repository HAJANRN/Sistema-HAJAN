#!/usr/bin/env node
/**
 * Agente do escritório para quando o banco principal fica na nuvem (Railway).
 *
 *   node scripts/sincronia-railway.mjs enviar  --config <arquivo.json>
 *     Envia para a nuvem as planilhas/PDFs que chegam no S: (só o que é novo ou mudou).
 *     Pedidos e PDFs: só os alterados nos últimos `diasPedidos` dias (o banco já tem o
 *     histórico e o importador nunca apaga pedido quando o arquivo some). Faturamento: a pasta
 *     inteira, porque o servidor tira o faturamento de um arquivo que sumir da pasta.
 *
 *   node scripts/sincronia-railway.mjs backup  --config <arquivo.json>
 *     Baixa uma cópia consistente do banco (confere a integridade antes de guardar) e espelha
 *     os arquivos que o sistema gravou na nuvem (relatórios, PDFs emitidos, clones) na pasta
 *     de backup. Guarda os últimos `manterDiarios` bancos e um por mês dos últimos
 *     `manterMensais` meses. Nunca apaga arquivo espelhado.
 *
 * Config (JSON, fora do repositório):
 *   {
 *     "url": "https://<servico>.up.railway.app",
 *     "tokenArquivo": "C:\\...\\token-sincronia.txt",   // o mesmo valor de FRIBOI_TOKEN_SINCRONIA
 *     "backupDir": "S:\\FRIBOI\\Backup Sistema HAJAN",
 *     "diasPedidos": 30, "manterDiarios": 30, "manterMensais": 12,
 *     "origens": { ... }   // opcional: troca as pastas do S: padrão abaixo
 *   }
 * Registro de cada execução em <backupDir>/sincronia.log.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { createGunzip } from 'node:zlib';

const NET_ROOT = 'S:\\FRIBOI\\zzz Gestão Pedidos';
const PEDIDOS_ROOT = 'S:\\FRIBOI\\Pedidos';

/** De onde vem cada destino da nuvem (as mesmas pastas que o servidor do escritório lê). */
export const ORIGENS_PADRAO = {
  pedidos: {
    pastas: [
      path.join(NET_ROOT, '@ Acompanhamento Pedido CXS'),
      path.join(NET_ROOT, '@@ ResumoSemanal CXS'),
      path.join(NET_ROOT, '@@ ResumoSemanal PÇS'),
      path.join(PEDIDOS_ROOT, 'CHQ'),
    ],
    extensoes: /\.(xlsx|xlsm)$/i,
    recentes: true,
  },
  'pedidos-pdf': {
    pastas: [path.join(NET_ROOT, 'Pedidos Ped+')],
    extensoes: /\.pdf$/i,
    recentes: true,
  },
  faturamento: {
    pastas: [path.join(NET_ROOT, 'Dados de faturamento')],
    extensoes: /\.xlsx$/i,
    recentes: false,
  },
  carteira: {
    pastas: ['S:\\FRIBOI\\financeiro\\carteira clientes'],
    extensoes: /^CARTEIRA DE TERCEIRO.*\.xlsx$/i,
    recentes: true,
  },
};

const DESTINOS_BACKUP = ['relatorios', 'pedidos-pdf', 'clones', 'anomalias-arquivos'];

function lerConfig(arquivo) {
  if (!arquivo) throw new Error('informe --config <arquivo.json>');
  const config = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  if (!/^https:\/\//.test(config.url ?? '') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(config.url ?? '')) {
    throw new Error('config.url precisa ser https:// (ou http://localhost para teste)');
  }
  const token = fs.readFileSync(config.tokenArquivo, 'utf8').trim();
  if (token.length < 32) throw new Error('o token de sincronia precisa ter 32+ caracteres');
  if (!config.backupDir) throw new Error('config.backupDir é obrigatório');
  const origens = {};
  for (const [nome, item] of Object.entries(config.origens ?? ORIGENS_PADRAO)) {
    origens[nome] = {
      ...item,
      extensoes: item.extensoes instanceof RegExp ? item.extensoes : new RegExp(item.extensoes, 'i'),
    };
  }
  return {
    url: config.url.replace(/\/+$/, ''),
    token,
    backupDir: config.backupDir,
    diasPedidos: Number(config.diasPedidos ?? 30),
    manterDiarios: Number(config.manterDiarios ?? 30),
    manterMensais: Number(config.manterMensais ?? 12),
    origens,
  };
}

function registrador(backupDir) {
  fs.mkdirSync(backupDir, { recursive: true });
  const log = path.join(backupDir, 'sincronia.log');
  return (mensagem) => {
    const linha = `${new Date().toISOString()} ${mensagem}`;
    console.log(linha);
    try {
      fs.appendFileSync(log, `${linha}\n`);
    } catch {
      // S: fora do ar: a linha já foi para o console
    }
  };
}

async function chamar(config, rota, opcoes = {}) {
  const resposta = await fetch(`${config.url}/api/sincronia${rota}`, {
    ...opcoes,
    headers: { 'x-token-sincronia': config.token, ...(opcoes.headers ?? {}) },
    signal: AbortSignal.timeout(opcoes.tempo ?? 10 * 60 * 1000),
  });
  if (!resposta.ok) {
    const texto = await resposta.text().catch(() => '');
    throw new Error(`${rota.split('?')[0]}: HTTP ${resposta.status} ${texto.slice(0, 200)}`);
  }
  return resposta;
}

/** Arquivos candidatos de um destino; nome repetido em duas pastas: vale o mais novo. */
export function candidatos(origem, { diasPedidos, agora = Date.now() }) {
  const limite = origem.recentes ? agora - diasPedidos * 86_400_000 : 0;
  const porNome = new Map();
  for (const pasta of origem.pastas) {
    let entradas;
    try {
      entradas = fs.readdirSync(pasta, { withFileTypes: true });
    } catch (erro) {
      throw new Error(`pasta inacessível ${pasta}: ${erro.code ?? erro.message}`);
    }
    for (const entrada of entradas) {
      const nome = entrada.name;
      if (!entrada.isFile() || nome.startsWith('~$') || nome.startsWith('.')) continue;
      if (!origem.extensoes.test(nome)) continue;
      const completo = path.join(pasta, nome);
      const stat = fs.statSync(completo);
      const mtime = Math.floor(stat.mtimeMs);
      if (mtime < limite || stat.size === 0) continue;
      const atual = porNome.get(nome);
      if (!atual || mtime > atual.mtime) porNome.set(nome, { nome, completo, mtime, tamanho: stat.size });
    }
  }
  return [...porNome.values()];
}

export async function enviar(config, log) {
  let enviados = 0;
  let falhas = 0;
  for (const [destino, origem] of Object.entries(config.origens)) {
    let lista;
    try {
      lista = candidatos(origem, config);
    } catch (erro) {
      falhas += 1;
      log(`enviar ${destino}: ${erro.message}`);
      continue;
    }
    let remoto;
    try {
      const { arquivos } = await (await chamar(config, `/manifesto?destino=${encodeURIComponent(destino)}`)).json();
      remoto = new Map(arquivos.map((item) => [item.caminho, item]));
    } catch (erro) {
      falhas += 1;
      log(`enviar ${destino}: ${erro.message}`);
      continue;
    }
    for (const arquivo of lista) {
      const la = remoto.get(arquivo.nome);
      if (la && la.tamanho === arquivo.tamanho && la.mtime === arquivo.mtime) continue;
      try {
        const corpo = fs.readFileSync(arquivo.completo);
        const consulta = new URLSearchParams({ destino, nome: arquivo.nome, mtime: String(arquivo.mtime) });
        await chamar(config, `/arquivo?${consulta}`, {
          method: 'PUT',
          body: corpo,
          headers: { 'Content-Type': 'application/octet-stream' },
        });
        enviados += 1;
        log(`enviado ${destino}/${arquivo.nome} (${corpo.length} bytes)`);
      } catch (erro) {
        falhas += 1;
        log(`falha ao enviar ${destino}/${arquivo.nome}: ${erro.message}`);
      }
    }
  }
  log(`enviar: ${enviados} arquivo(s) enviado(s), ${falhas} falha(s)`);
  return { enviados, falhas };
}

/** Confere se o arquivo é um banco SQLite íntegro com as tabelas principais. */
export function conferirBanco(arquivo) {
  const db = new DatabaseSync(arquivo, { readOnly: true });
  try {
    const integridade = db.prepare('PRAGMA integrity_check').get()?.integrity_check;
    if (integridade !== 'ok') throw new Error(`integridade: ${integridade}`);
    const pedidos = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
    return { pedidos };
  } finally {
    db.close();
  }
}

const dia = (data) => data.toISOString().slice(0, 10);

/** Bancos a apagar: fica o mais novo de cada um dos últimos `diarios` dias e de `mensais` meses. */
export function bancosParaApagar(nomes, { diarios, mensais }) {
  const datados = nomes
    .map((nome) => ({ nome, data: /^hajan-(\d{4}-\d{2}-\d{2})_\d{4}\.db\.gz$/.exec(nome)?.[1] }))
    .filter((item) => item.data)
    .sort((a, b) => b.nome.localeCompare(a.nome));
  const manter = new Set();
  const dias = new Set();
  const meses = new Set();
  for (const item of datados) {
    if (!dias.has(item.data) && dias.size < diarios) {
      dias.add(item.data);
      manter.add(item.nome);
    }
  }
  for (const item of datados) {
    const mes = item.data.slice(0, 7);
    if (!meses.has(mes) && meses.size < mensais) {
      meses.add(mes);
      manter.add(item.nome);
    }
  }
  return datados.filter((item) => !manter.has(item.nome)).map((item) => item.nome);
}

async function baixarBanco(config, log) {
  const pasta = path.join(config.backupDir, 'banco');
  fs.mkdirSync(pasta, { recursive: true });
  const agora = new Date();
  const carimbo = `${dia(agora)}_${agora.toTimeString().slice(0, 5).replace(':', '')}`;
  const final = path.join(pasta, `hajan-${carimbo}.db.gz`);
  const parcial = `${final}.parcial`;
  const conferencia = path.join(os.tmpdir(), `hajan-backup-${process.pid}.db`);
  try {
    const resposta = await chamar(config, '/banco', { tempo: 30 * 60 * 1000 });
    await pipeline(Readable.fromWeb(resposta.body), fs.createWriteStream(parcial));
    await pipeline(fs.createReadStream(parcial), createGunzip(), fs.createWriteStream(conferencia));
    const { pedidos } = conferirBanco(conferencia);
    fs.renameSync(parcial, final);
    log(`backup do banco: ${path.basename(final)} (${fs.statSync(final).size} bytes, ${pedidos} pedidos, íntegro)`);
  } finally {
    fs.rmSync(parcial, { force: true });
    fs.rmSync(conferencia, { force: true });
  }
  const sobras = bancosParaApagar(fs.readdirSync(pasta), {
    diarios: config.manterDiarios,
    mensais: config.manterMensais,
  });
  for (const nome of sobras) {
    fs.rmSync(path.join(pasta, nome), { force: true });
    log(`backup antigo removido: ${nome}`);
  }
}

async function espelharArquivos(config, log) {
  let baixados = 0;
  for (const destino of DESTINOS_BACKUP) {
    const base = path.join(config.backupDir, 'arquivos', destino);
    let arquivos;
    try {
      ({ arquivos } = await (await chamar(config, `/manifesto?destino=${destino}`)).json());
    } catch (erro) {
      // servidor ainda sem essa pasta (publicação atrasada): segue com o resto do backup
      if (!erro.message.includes('HTTP 400')) throw erro;
      log(`backup: o servidor não tem a pasta ${destino}`);
      continue;
    }
    for (const item of arquivos) {
      const partes = item.caminho.split('/');
      if (partes.some((parte) => !parte || parte === '.' || parte === '..')) continue;
      const local = path.join(base, ...partes);
      try {
        const stat = fs.statSync(local);
        if (stat.size === item.tamanho && Math.floor(stat.mtimeMs) === item.mtime) continue;
      } catch {
        // ainda não existe aqui
      }
      fs.mkdirSync(path.dirname(local), { recursive: true });
      const consulta = new URLSearchParams({ destino, caminho: item.caminho });
      const resposta = await chamar(config, `/arquivo?${consulta}`);
      const parcial = `${local}.parcial`;
      await pipeline(Readable.fromWeb(resposta.body), fs.createWriteStream(parcial));
      const data = new Date(item.mtime);
      fs.utimesSync(parcial, data, data);
      fs.renameSync(parcial, local);
      baixados += 1;
    }
  }
  log(`backup dos arquivos: ${baixados} arquivo(s) novo(s) ou alterado(s)`);
  return baixados;
}

export async function backup(config, log) {
  await baixarBanco(config, log);
  await espelharArquivos(config, log);
}

async function principal() {
  const [modo] = process.argv.slice(2);
  const indice = process.argv.indexOf('--config');
  const config = lerConfig(indice > 0 ? process.argv[indice + 1] : null);
  const log = registrador(config.backupDir);
  if (modo === 'enviar') {
    const { falhas } = await enviar(config, log);
    process.exitCode = falhas ? 1 : 0;
  } else if (modo === 'backup') {
    await backup(config, log);
  } else {
    throw new Error('modo: enviar | backup');
  }
}

if (import.meta.url === `file:///${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('sincronia-railway.mjs')) {
  principal().catch((erro) => {
    try {
      const indice = process.argv.indexOf('--config');
      const config = JSON.parse(fs.readFileSync(process.argv[indice + 1], 'utf8'));
      registrador(config.backupDir)(`ERRO ${erro.message}`);
    } catch {
      console.error(erro);
    }
    process.exitCode = 1;
  });
}
