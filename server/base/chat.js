import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';
import { DATA_DIR } from '../config.js';
import { identidadeFirebaseDaSessao, modoFirebase, papel, usuarioDaSessao } from '../usuarios/acesso.js';
import { ehEquipe } from '../usuarios/equipes.js';
import { gravar } from '../emissor/emissorBanco.js';
import { listarUsuariosFirebase, usuarioFirebase } from '../usuarios/firebaseAuth.js';

const LIMITE_MENSAGEM = 4000;
const LIMITE_ANEXO = 15 * 1024 * 1024;
const LIMITE_HISTORICO = 100;
const DURACAO_DIGITACAO = 5000;
const PASTA_ANEXOS = path.join(DATA_DIR, 'chat');

const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const bancoChat = () => prepararChat(gravar());
const participantes = new Set();
const digitando = new Map();
let diretorioFirebaseCache = null;
let diretorioFirebaseExpira = 0;

export function prepararChat(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_conversas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      participante_a TEXT NOT NULL,
      participante_b TEXT NOT NULL,
      criada_em TEXT NOT NULL,
      atualizada_em TEXT NOT NULL,
      ultima_mensagem_id INTEGER,
      UNIQUE (participante_a, participante_b)
    );
    CREATE TABLE IF NOT EXISTS chat_mensagens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversa_id INTEGER NOT NULL REFERENCES chat_conversas(id),
      remetente_id TEXT NOT NULL,
      remetente_nome TEXT NOT NULL,
      texto TEXT NOT NULL DEFAULT '',
      criada_em TEXT NOT NULL,
      lida_em TEXT,
      anexo_nome TEXT,
      anexo_tipo TEXT,
      anexo_bytes INTEGER,
      anexo_arquivo TEXT
    );
    CREATE INDEX IF NOT EXISTS chat_mensagens_conversa_id
      ON chat_mensagens (conversa_id, id);
    CREATE INDEX IF NOT EXISTS chat_mensagens_nao_lidas
      ON chat_mensagens (conversa_id, remetente_id, lida_em);
  `);
  return db;
}

function parOrdenado(a, b) {
  return a < b ? [a, b] : [b, a];
}

function conversaDoParticipante(db, conversaId, participanteId) {
  const conversa = db
    .prepare('SELECT * FROM chat_conversas WHERE id = ?')
    .get(Number(conversaId));
  if (!conversa || (conversa.participante_a !== participanteId && conversa.participante_b !== participanteId)) {
    throw erro(404, 'conversa não encontrada');
  }
  return conversa;
}

export function abrirConversa(db, pessoa, destinatario) {
  if (!pessoa?.id || !destinatario?.id || pessoa.id === destinatario.id) {
    throw erro(400, 'escolha outra pessoa para iniciar a conversa');
  }
  const [a, b] = parOrdenado(pessoa.id, destinatario.id);
  const agora = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO chat_conversas
      (participante_a, participante_b, criada_em, atualizada_em)
     VALUES (?, ?, ?, ?)`,
  ).run(a, b, agora, agora);
  return db
    .prepare('SELECT id FROM chat_conversas WHERE participante_a = ? AND participante_b = ?')
    .get(a, b);
}

export function listarConversas(db, pessoaId) {
  const linhas = db
    .prepare(
      `SELECT c.id, c.participante_a, c.participante_b, c.atualizada_em,
              m.texto AS ultima_texto, m.remetente_id AS ultimo_remetente,
              m.criada_em AS ultima_data, m.anexo_nome AS ultimo_anexo,
              (SELECT COUNT(*) FROM chat_mensagens nao_lidas
                WHERE nao_lidas.conversa_id = c.id
                  AND nao_lidas.remetente_id != ?
                  AND nao_lidas.lida_em IS NULL) AS nao_lidas
         FROM chat_conversas c
         LEFT JOIN chat_mensagens m ON m.id = c.ultima_mensagem_id
        WHERE c.participante_a = ? OR c.participante_b = ?
        ORDER BY c.atualizada_em DESC, c.id DESC`,
    )
    .all(pessoaId, pessoaId, pessoaId);
  return linhas.map((linha) => ({
    id: Number(linha.id),
    pessoaId: linha.participante_a === pessoaId ? linha.participante_b : linha.participante_a,
    atualizadaEm: linha.atualizada_em,
    ultimaMensagem: linha.ultima_data
      ? {
          texto: linha.ultima_texto || (linha.ultimo_anexo ? `📎 ${linha.ultimo_anexo}` : ''),
          remetenteId: linha.ultimo_remetente,
          criadaEm: linha.ultima_data,
        }
      : null,
    naoLidas: Number(linha.nao_lidas),
  }));
}

function mensagemPublica(linha) {
  return {
    id: Number(linha.id),
    conversaId: Number(linha.conversa_id),
    remetenteId: linha.remetente_id,
    remetenteNome: linha.remetente_nome,
    texto: linha.texto,
    criadaEm: linha.criada_em,
    lidaEm: linha.lida_em ?? null,
    anexo: linha.anexo_arquivo
      ? {
          nome: linha.anexo_nome,
          tipo: linha.anexo_tipo,
          bytes: Number(linha.anexo_bytes),
          url: `/api/chat/mensagens/${linha.id}/anexo`,
        }
      : null,
  };
}

export function listarMensagens(db, conversaId, pessoaId, busca = '') {
  conversaDoParticipante(db, conversaId, pessoaId);
  const termo = String(busca ?? '').trim().slice(0, 120);
  const linhas = termo
    ? db
        .prepare(
          `SELECT * FROM chat_mensagens
            WHERE conversa_id = ? AND instr(lower(texto), lower(?)) > 0
            ORDER BY id DESC LIMIT ?`,
        )
        .all(Number(conversaId), termo, LIMITE_HISTORICO)
        .reverse()
    : db
        .prepare('SELECT * FROM chat_mensagens WHERE conversa_id = ? ORDER BY id DESC LIMIT ?')
        .all(Number(conversaId), LIMITE_HISTORICO)
        .reverse();
  return linhas.map(mensagemPublica);
}

export function marcarMensagensLidas(db, conversaId, pessoaId) {
  conversaDoParticipante(db, conversaId, pessoaId);
  return db.prepare(
    `UPDATE chat_mensagens SET lida_em = ?
      WHERE conversa_id = ? AND remetente_id != ? AND lida_em IS NULL`,
  ).run(new Date().toISOString(), Number(conversaId), pessoaId).changes;
}

export function enviarMensagem(db, { conversaId, pessoa, texto }) {
  conversaDoParticipante(db, conversaId, pessoa.id);
  if (typeof texto !== 'string') throw erro(400, 'escreva uma mensagem antes de enviar');
  const corpo = texto.trim();
  if (!corpo) throw erro(400, 'escreva uma mensagem antes de enviar');
  if (corpo.length > LIMITE_MENSAGEM) throw erro(400, `a mensagem pode ter até ${LIMITE_MENSAGEM} caracteres`);
  const criadaEm = new Date().toISOString();
  const resultado = db
    .prepare(
      `INSERT INTO chat_mensagens (conversa_id, remetente_id, remetente_nome, texto, criada_em)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(Number(conversaId), pessoa.id, pessoa.nome, corpo, criadaEm);
  db.prepare('UPDATE chat_conversas SET atualizada_em = ?, ultima_mensagem_id = ? WHERE id = ?')
    .run(criadaEm, Number(resultado.lastInsertRowid), Number(conversaId));
  return db
    .prepare('SELECT * FROM chat_mensagens WHERE id = ?')
    .get(Number(resultado.lastInsertRowid));
}

function pessoasDaSessao(req, db) {
  const id = usuarioDaSessao(req);
  const lista = [];
  if (id !== null) {
    const usuarios = db
      .prepare('SELECT id, nome, papel FROM usuarios WHERE ativo = 1 ORDER BY nome COLLATE NOCASE')
      .all();
    for (const usuario of usuarios) {
      lista.push({
        id: `u:${Number(usuario.id)}`,
        nome: usuario.nome,
        papel: usuario.papel,
      });
    }
    lista.push({ id: 'admin', nome: 'Administração', papel: 'administracao' });
    return lista;
  }

  if (modoFirebase()) {
    return null;
  }
  if (papel(req) === 'administracao') {
    const usuarios = db
      .prepare('SELECT id, nome, papel FROM usuarios WHERE ativo = 1 ORDER BY nome COLLATE NOCASE')
      .all();
    return [
      { id: 'admin', nome: 'Administração', papel: 'administracao' },
      ...usuarios.map((usuario) => ({
        id: `u:${Number(usuario.id)}`,
        nome: usuario.nome,
        papel: usuario.papel,
      })),
    ];
  }
  return [];
}

async function perfilDaPessoa(req, db) {
  const id = usuarioDaSessao(req);
  if (id !== null) {
    const usuario = db.prepare('SELECT id, nome, papel, ativo FROM usuarios WHERE id = ?').get(id);
    if (!usuario || !usuario.ativo) throw erro(401, 'sua conta não está mais ativa');
    return { id: `u:${Number(usuario.id)}`, nome: usuario.nome, papel: usuario.papel };
  }
  if (modoFirebase()) {
    const uid = identidadeFirebaseDaSessao(req);
    if (!uid) throw erro(401, 'entre novamente para iniciar o chat');
    const usuario = await usuarioFirebase(uid);
    if (!usuario || !ehEquipe(usuario.customClaims?.papel)) throw erro(401, 'sua conta não tem acesso ao chat');
    return {
      id: `f:${uid}`,
      nome: usuario.displayName || usuario.email || 'Usuário',
      papel: usuario.customClaims.papel,
    };
  }
  if (papel(req) === 'administracao') return { id: 'admin', nome: 'Administração', papel: 'administracao' };
  throw erro(401, 'entre novamente para iniciar o chat');
}

async function diretorioDaSessao(req, db, pessoaAtual) {
  if (!modoFirebase()) {
    const pessoas = pessoasDaSessao(req, db);
    if (!pessoas) throw erro(503, 'não consegui carregar as pessoas do chat');
    return pessoas;
  }
  if (!diretorioFirebaseCache || Date.now() >= diretorioFirebaseExpira) {
    const contas = await listarUsuariosFirebase();
    diretorioFirebaseCache = contas.map((conta) => ({
      id: `f:${conta.uid}`,
      nome: conta.displayName || conta.email || 'Usuário',
      papel: conta.customClaims.papel,
    }));
    diretorioFirebaseExpira = Date.now() + 30_000;
  }
  return diretorioFirebaseCache.map((pessoa) => ({ ...pessoa })).concat(pessoaAtual.id.startsWith('f:') ? [] : [pessoaAtual]);
}

function pessoaPorId(pessoas, id) {
  return pessoas.find((pessoa) => pessoa.id === id);
}

function notificarAtualizacao() {
  for (const resposta of participantes) {
    if (!resposta.writableEnded) resposta.write('event: chat\ndata: {"atualizar":true}\n\n');
  }
}

function responderErro(res, causa, mensagem) {
  const status = Number(causa?.status);
  if (status >= 400 && status < 500) return res.status(status).json({ error: causa.message });
  console.error(`chat: ${causa?.message ?? causa}`);
  if (!res.headersSent) res.status(500).json({ error: mensagem });
}

export const router = express.Router();

router.get('/pessoas', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const pessoas = await diretorioDaSessao(req, db, atual);
    res.json({
      atual,
      pessoas: pessoas.filter((pessoa) => pessoa.id !== atual.id),
    });
  } catch (causa) {
    responderErro(res, causa, 'não consegui carregar as pessoas do chat');
  }
});

router.get('/conversas', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const pessoas = await diretorioDaSessao(req, db, atual);
    const porId = new Map(pessoas.map((pessoa) => [pessoa.id, pessoa]));
    const conversas = listarConversas(db, atual.id).map((conversa) => ({
      ...conversa,
      pessoa: porId.get(conversa.pessoaId) ?? { id: conversa.pessoaId, nome: 'Usuário', papel: '' },
    }));
    res.json({ conversas });
  } catch (causa) {
    responderErro(res, causa, 'não consegui carregar as conversas');
  }
});

router.post('/conversas', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const pessoas = await diretorioDaSessao(req, db, atual);
    const destinatario = pessoaPorId(pessoas, req.body?.pessoaId);
    if (!destinatario) throw erro(404, 'pessoa não encontrada');
    const conversa = abrirConversa(db, atual, destinatario);
    notificarAtualizacao();
    res.json({
      id: Number(conversa.id),
      pessoa: destinatario,
      mensagens: listarMensagens(db, conversa.id, atual.id),
    });
  } catch (causa) {
    responderErro(res, causa, 'não consegui iniciar a conversa');
  }
});

router.get('/conversas/:id/mensagens', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const busca = String(req.query.busca ?? '');
    if (!busca.trim() && marcarMensagensLidas(db, req.params.id, atual.id)) notificarAtualizacao();
    const mensagens = listarMensagens(db, req.params.id, atual.id, busca);
    res.json({ mensagens });
  } catch (causa) {
    responderErro(res, causa, 'não consegui carregar as mensagens');
  }
});

router.post('/conversas/:id/mensagens', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const mensagem = enviarMensagem(db, {
      conversaId: req.params.id,
      pessoa: atual,
      texto: req.body?.texto,
    });
    notificarAtualizacao();
    res.status(201).json({ mensagem: mensagemPublica(mensagem) });
  } catch (causa) {
    responderErro(res, causa, 'não consegui enviar a mensagem');
  }
});

router.post('/conversas/:id/anexos', (req, res, next) => {
  express.raw({ type: 'application/octet-stream', limit: LIMITE_ANEXO })(req, res, (causa) => {
    if (!causa) return next();
    if (causa.type === 'entity.too.large') return res.status(413).json({ error: 'o anexo pode ter até 15 MB' });
    return res.status(400).json({ error: 'não consegui ler o arquivo enviado' });
  });
}, async (req, res) => {
  let arquivoSalvo = null;
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const conversa = conversaDoParticipante(db, req.params.id, atual.id);
    const bytes = req.body;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw erro(400, 'selecione um arquivo');
    if (bytes.length > LIMITE_ANEXO) throw erro(413, 'o anexo pode ter até 15 MB');
    const nome = path.basename(String(req.query.nome ?? '').replaceAll('\\', '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160);
    if (!nome) throw erro(400, 'o arquivo precisa ter um nome válido');
    const tipo = String(req.get('X-File-Type') ?? 'application/octet-stream').slice(0, 120);
    const agora = new Date().toISOString();
    const nomeArmazenado = `${randomUUID()}.bin`;
    await fs.mkdir(PASTA_ANEXOS, { recursive: true });
    arquivoSalvo = path.join(PASTA_ANEXOS, nomeArmazenado);
    await fs.writeFile(arquivoSalvo, bytes, { flag: 'wx' });
    const texto = String(req.query.texto ?? '').trim();
    if (texto.length > LIMITE_MENSAGEM) throw erro(400, `a mensagem pode ter até ${LIMITE_MENSAGEM} caracteres`);
    const resultado = db.prepare(
      `INSERT INTO chat_mensagens
        (conversa_id, remetente_id, remetente_nome, texto, criada_em,
         anexo_nome, anexo_tipo, anexo_bytes, anexo_arquivo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(Number(conversa.id), atual.id, atual.nome, texto, agora, nome, tipo, bytes.length, nomeArmazenado);
    db.prepare('UPDATE chat_conversas SET atualizada_em = ?, ultima_mensagem_id = ? WHERE id = ?')
      .run(agora, Number(resultado.lastInsertRowid), Number(conversa.id));
    const mensagem = db.prepare('SELECT * FROM chat_mensagens WHERE id = ?').get(Number(resultado.lastInsertRowid));
    arquivoSalvo = null;
    notificarAtualizacao();
    res.status(201).json({ mensagem: mensagemPublica(mensagem) });
  } catch (causa) {
    if (arquivoSalvo) {
      try {
        await fs.unlink(arquivoSalvo);
      } catch (falhaRemocao) {
        console.error('chat: não consegui remover anexo após falha:', falhaRemocao);
      }
    }
    responderErro(res, causa, 'não consegui salvar o anexo');
  }
});

router.get('/mensagens/:id/anexo', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    const mensagem = db.prepare(
      `SELECT m.anexo_nome, m.anexo_arquivo
         FROM chat_mensagens m JOIN chat_conversas c ON c.id = m.conversa_id
        WHERE m.id = ? AND (c.participante_a = ? OR c.participante_b = ?)`,
    ).get(Number(req.params.id), atual.id, atual.id);
    if (!mensagem?.anexo_arquivo || !/^[a-f0-9-]+\.bin$/.test(mensagem.anexo_arquivo)) {
      throw erro(404, 'anexo não encontrado');
    }
    res.set('X-Content-Type-Options', 'nosniff');
    res.download(path.join(PASTA_ANEXOS, mensagem.anexo_arquivo), mensagem.anexo_nome, (causa) => {
      if (causa && !res.headersSent) responderErro(res, causa, 'não consegui baixar o anexo');
    });
  } catch (causa) {
    responderErro(res, causa, 'não consegui baixar o anexo');
  }
});

router.post('/conversas/:id/digitando', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    conversaDoParticipante(db, req.params.id, atual.id);
    const chave = `${req.params.id}:${atual.id}`;
    const estavaDigitando = digitando.has(chave);
    if (req.body?.digitando === true) digitando.set(chave, { pessoa: atual, expira: Date.now() + DURACAO_DIGITACAO });
    else digitando.delete(chave);
    if (estavaDigitando !== digitando.has(chave)) notificarAtualizacao();
    res.json({ ok: true });
  } catch (causa) {
    responderErro(res, causa, 'não consegui atualizar o indicador de digitação');
  }
});

router.get('/conversas/:id/digitando', async (req, res) => {
  try {
    const db = bancoChat();
    const atual = await perfilDaPessoa(req, db);
    conversaDoParticipante(db, req.params.id, atual.id);
    const agora = Date.now();
    const outros = [];
    for (const [chave, valor] of digitando) {
      if (valor.expira <= agora) {
        digitando.delete(chave);
      } else if (chave.startsWith(`${req.params.id}:`) && valor.pessoa.id !== atual.id) {
        outros.push(valor.pessoa.nome);
      }
    }
    res.json({ pessoas: outros });
  } catch (causa) {
    responderErro(res, causa, 'não consegui consultar quem está digitando');
  }
});

router.get('/eventos', async (req, res) => {
  try {
    await perfilDaPessoa(req, bancoChat());
    res.status(200).set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 5000\n\n');
    participantes.add(res);
    const heartbeat = setInterval(() => {
      if (!res.writableEnded) res.write(': keep-alive\n\n');
    }, 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      participantes.delete(res);
    });
  } catch (causa) {
    responderErro(res, causa, 'não consegui conectar ao chat em tempo real');
  }
});

export { LIMITE_ANEXO };
